//! Постоянный ASR-воркер на tinyasr (vendored: ../vendor/tinyasr).
//!
//! Протокол через stdin/stdout (little-endian):
//!   запрос: u32 len + lang(utf8) | u32 n_samples | n_samples * f32le (16 кГц, mono, [-1, 1])
//!   ответ:  u32 len + JSON(utf8)
//!
//! Первый фрейм ответа после старта — готовность:
//!   {"ok":true,"ready":true,"langs":["en","ru","uk"],"load_ms":123}
//! Ответ на запрос:
//!   {"ok":true,"text":"...","lang":"ru","ms":123}
//!   {"ok":false,"error":"invalid_language","message":"..."}
//!
//! Процесс живёт, пока открыт stdin; при ошибке чтения/записи или фатальном
//! запросе выходит — супервизор (voice_service.py) перезапускает его.

use std::env;
use std::io::{self, Read, Write};
use std::process;
use std::time::Instant;

use tinyasr::{Models, Transcription, DEFAULT_BEAM};

/// Защита от случайно огромного запроса: 60 секунд аудио 16 кГц.
const MAX_SAMPLES: usize = 60 * 16_000;

struct Config {
    vad: String,
    models: Vec<String>,
    threads: usize,
    beam: usize,
    context: Vec<String>,
    context_score: f32,
}

fn need<'a>(args: &'a [String], index: usize, key: &str) -> Result<&'a str, String> {
    args.get(index + 1)
        .map(String::as_str)
        .ok_or_else(|| format!("{key}: не указано значение"))
}

fn parse_args() -> Result<Config, String> {
    let args: Vec<String> = env::args().skip(1).collect();
    let mut vad: Option<String> = None;
    let mut models: Vec<String> = Vec::new();
    let mut threads: usize = 1;
    let mut beam: usize = DEFAULT_BEAM;
    let mut context: Vec<String> = Vec::new();
    let mut context_score: f32 = 1.5;
    let mut i = 0;
    while i < args.len() {
        let key = args[i].as_str();
        match key {
            "--vad" => {
                vad = Some(need(&args, i, key)?.to_string());
                i += 2;
            }
            "--model" => {
                models.push(need(&args, i, key)?.to_string());
                i += 2;
            }
            "--threads" => {
                threads = need(&args, i, key)?
                    .parse()
                    .map_err(|_| "--threads: ожидается число".to_string())?;
                i += 2;
            }
            "--beam" => {
                beam = need(&args, i, key)?
                    .parse()
                    .map_err(|_| "--beam: ожидается число".to_string())?;
                i += 2;
            }
            "--context" => {
                context = need(&args, i, key)?
                    .split(';')
                    .map(str::trim)
                    .filter(|part| !part.is_empty())
                    .map(str::to_string)
                    .collect();
                i += 2;
            }
            "--context-score" => {
                context_score = need(&args, i, key)?
                    .parse()
                    .map_err(|_| "--context-score: ожидается число".to_string())?;
                i += 2;
            }
            other => return Err(format!("неизвестный аргумент: {other}")),
        }
    }
    let vad = vad.ok_or_else(|| "--vad обязателен".to_string())?;
    if models.is_empty() {
        return Err("нужен хотя бы один --model".to_string());
    }
    Ok(Config {
        vad,
        models,
        threads: threads.max(1),
        beam: beam.max(1),
        context,
        context_score,
    })
}

fn read_u32(input: &mut impl Read) -> io::Result<Option<u32>> {
    let mut buf = [0u8; 4];
    let mut filled = 0;
    while filled < 4 {
        match input.read(&mut buf[filled..]) {
            Ok(0) if filled == 0 => return Ok(None),
            Ok(0) => return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "обрыв фрейма")),
            Ok(n) => filled += n,
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(err),
        }
    }
    Ok(Some(u32::from_le_bytes(buf)))
}

fn write_frame(out: &mut impl Write, json: &str) -> io::Result<()> {
    out.write_all(&(json.len() as u32).to_le_bytes())?;
    out.write_all(json.as_bytes())?;
    out.flush()
}

fn json_escape(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 8);
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out
}

struct Asr {
    models: Vec<Models>,
    /// (код модели как есть, ключ в нижнем регистре, индекс модели)
    langs: Vec<(String, String, usize)>,
    beam: usize,
    context: Vec<String>,
    context_score: f32,
}

enum TranscribeError {
    Language(String),
    Worker(String),
}

impl Asr {
    fn load(config: &Config) -> Result<Asr, String> {
        let mut models = Vec::with_capacity(config.models.len());
        for path in &config.models {
            let mut model = Models::load_file(path, &config.vad)
                .map_err(|err| format!("не удалось загрузить модель {path}: {err}"))?;
            model.set_threads(config.threads);
            models.push(model);
        }
        let mut langs = Vec::new();
        for (index, model) in models.iter().enumerate() {
            for code in model.langs() {
                langs.push((
                    code.to_string(),
                    code.to_ascii_lowercase().replace('_', "-"),
                    index,
                ));
            }
        }
        Ok(Asr {
            models,
            langs,
            beam: config.beam,
            context: config.context.clone(),
            context_score: config.context_score,
        })
    }

    fn resolve_lang(&self, requested: &str) -> Option<(String, usize)> {
        let key = requested.trim().to_ascii_lowercase().replace('_', "-");
        if key.is_empty() {
            return None;
        }
        if let Some((code, _, index)) = self.langs.iter().find(|(_, k, _)| *k == key) {
            return Some((code.clone(), *index));
        }
        let base = key.split('-').next().unwrap_or("");
        self.langs
            .iter()
            .find(|(_, k, _)| k.split('-').next() == Some(base))
            .map(|(code, _, index)| (code.clone(), *index))
    }

    fn supported(&self) -> String {
        self.langs
            .iter()
            .map(|(code, _, _)| code.as_str())
            .collect::<Vec<_>>()
            .join(", ")
    }

    fn transcribe(&self, requested_lang: &str, pcm: &[f32]) -> Result<(String, String), TranscribeError> {
        let (code, index) = self.resolve_lang(requested_lang).ok_or_else(|| {
            TranscribeError::Language(format!(
                "Язык «{}» не поддерживается загруженной моделью; доступны: {}",
                requested_lang.trim(),
                self.supported()
            ))
        })?;
        let model = &self.models[index];
        let mut transcription =
            Transcription::new(model, &code, self.beam).map_err(TranscribeError::Worker)?;
        if !self.context.is_empty() {
            let phrases: Vec<&str> = self.context.iter().map(String::as_str).collect();
            transcription.set_context_phrases(&phrases, self.context_score);
        }
        transcription.push(pcm);
        transcription.finish();
        let mut text = String::new();
        while let Some(words) = transcription.next() {
            for word in words {
                if !text.is_empty() && !word.join {
                    text.push(' ');
                }
                text.push_str(&word.text);
            }
        }
        Ok((text, code))
    }
}

fn main() {
    let config = match parse_args() {
        Ok(config) => config,
        Err(err) => {
            eprintln!("asr_worker: {err}");
            process::exit(2);
        }
    };
    let started = Instant::now();
    let asr = match Asr::load(&config) {
        Ok(asr) => asr,
        Err(err) => {
            eprintln!("asr_worker: {err}");
            process::exit(1);
        }
    };
    let load_ms = started.elapsed().as_millis();

    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut input = io::BufReader::new(stdin.lock());
    let mut output = io::BufWriter::new(stdout.lock());

    let langs_json = asr
        .langs
        .iter()
        .map(|(code, _, _)| format!("\"{}\"", json_escape(code)))
        .collect::<Vec<_>>()
        .join(",");
    let ready = format!(
        "{{\"ok\":true,\"ready\":true,\"langs\":[{langs_json}],\"load_ms\":{load_ms}}}"
    );
    if write_frame(&mut output, &ready).is_err() {
        return;
    }
    eprintln!(
        "asr_worker: готов, языки: {}, загрузка {} мс",
        asr.supported(),
        load_ms
    );

    loop {
        let lang_len = match read_u32(&mut input) {
            Ok(Some(len)) => len as usize,
            Ok(None) => break,
            Err(_) => break,
        };
        if lang_len > 64 {
            let _ = write_frame(
                &mut output,
                "{\"ok\":false,\"error\":\"invalid_request\",\"message\":\"Слишком длинный код языка\"}",
            );
            break;
        }
        let mut lang_buf = vec![0u8; lang_len];
        if input.read_exact(&mut lang_buf).is_err() {
            break;
        }
        let lang = String::from_utf8_lossy(&lang_buf).trim().to_string();

        let n_samples = match read_u32(&mut input) {
            Ok(Some(count)) => count as usize,
            _ => break,
        };
        if n_samples > MAX_SAMPLES {
            let _ = write_frame(
                &mut output,
                "{\"ok\":false,\"error\":\"audio_too_large\",\"message\":\"Аудио длиннее 60 секунд\"}",
            );
            break;
        }
        let mut raw = vec![0u8; n_samples * 4];
        if n_samples > 0 && input.read_exact(&mut raw).is_err() {
            break;
        }
        let pcm: Vec<f32> = raw
            .chunks_exact(4)
            .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
            .collect();

        let started = Instant::now();
        let response = match asr.transcribe(&lang, &pcm) {
            Ok((text, code)) => format!(
                "{{\"ok\":true,\"text\":\"{}\",\"lang\":\"{}\",\"ms\":{}}}",
                json_escape(&text),
                json_escape(&code),
                started.elapsed().as_millis()
            ),
            Err(TranscribeError::Language(message)) => format!(
                "{{\"ok\":false,\"error\":\"invalid_language\",\"message\":\"{}\"}}",
                json_escape(&message)
            ),
            Err(TranscribeError::Worker(message)) => format!(
                "{{\"ok\":false,\"error\":\"worker_error\",\"message\":\"{}\"}}",
                json_escape(&message)
            ),
        };
        if write_frame(&mut output, &response).is_err() {
            break;
        }
    }
}
