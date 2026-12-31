"""Локальное распознавание речи для голосового поиска (tinyasr, CPU int8).

Сайдкар сайта: слушает только 127.0.0.1. HTTP-слой (FastAPI) принимает аудио
из браузера, декодирует его через PyAV (ffmpeg внутри) в PCM 16 кГц mono и
передаёт в постоянный Rust-воркер asr_worker (asr_worker/src/main.rs), который
держит модель(и) tinyasr в памяти. tinyasr — INT4 Zipformer: ~37 МБ на модель,
~150 МБ RAM, доли секунды на фразу.

Контракт HTTP:

  GET  /health      -> {"status": "ok", "model": "...", "ready": true, "languages": [...]}
  POST /transcribe  (multipart: audio=<файл>, language?=<код>)
      -> 200 {"text": "...", "language": "ru", "duration_ms": 1500, "elapsed_ms": 120}
      -> 400 {"error": {"code": "invalid_audio" | "invalid_language" | "invalid_request", ...}}
      -> 413 {"error": {"code": "audio_too_large", ...}}
      -> 429 {"error": {"code": "busy", ...}}
      -> 503 {"error": {"code": "model_not_ready", ...}}

Аудио не сохраняется на диск и не логируется: в лог пишутся только размер,
язык, длительность и время обработки. Язык по умолчанию — VOICE_LANGUAGE (ru);
модель en-ru-uk понимает ещё en и uk. Запрос неподдерживаемого языка — 400
invalid_language со списком доступных (tinyasr распознаёт строго один язык
за раз, выбранный заранее).

Протокол с воркером (stdin/stdout, little-endian) описан в asr_worker/src/main.rs.
Если воркер упал, клиент перезапускает его на следующем запросе.
"""

from __future__ import annotations

import gc
import io
import json
import logging
import os
import re
import struct
import subprocess
import threading
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

import av
import numpy as np
from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

logger = logging.getLogger("voice_service")

SERVICE_DIR = Path(__file__).resolve().parent
SAMPLE_RATE = 16_000
# Файл хотвордов (генерирует `bun run voice:context` из каталога сайта):
# одна фраза на строку, строки с # — комментарии. Env VOICE_CONTEXT_PHRASES
# (через ;) перекрывает файл.
DEFAULT_CONTEXT_FILE = "context-phrases.txt"
CONTEXT_FILE_MAX_PHRASES = 150

# Подсказки-хотворды для декодера: бренды и термины каталога. tinyasr добавляет
# их в биасинг поиска — короткие названия («Барби», «Дефа Люси») не искажаются.
DEFAULT_CONTEXT_PHRASES = (
    "Кукла Барби",
    "Monster High",
    "Монстер Хай",
    "Defa Lucy",
    "Дефа Люси",
    "Bratz",
    "Братц",
    "Integrity Toys",
    "Mirror Mi",
    "Atomic Lab",
    "Hot Wheels",
    "Masters of the Universe",
    "кукла",
    "кукольная одежда",
    "аксессуары",
    "набор",
    "домик",
    "коляска",
    "коллекционная кукла",
)

LANGUAGE_PATTERN = re.compile(r"^[a-z]{2,3}$")


@dataclass(frozen=True)
class VoiceConfig:
    host: str = "127.0.0.1"
    port: int = 3004
    # Файлы моделей tinyasr (.tzf, распакованные из .tzf.gz); путь относительно
    # каталога сервиса или абсолютный. Можно несколько через запятую — языки
    # объединяются (VOICE_MODELS=models/en-ru-uk.tzf,models/pl-cs-sk.tzf).
    models: tuple[str, ...] = ("models/en-ru-uk.tzf",)
    vad: str = "models/silero_vad.onnx"
    language: str = "ru"
    # Ширина бима full-context прохода (tinyasr: 1 — жадный, 4 — по умолчанию).
    beam: int = 4
    cpu_threads: int = 2
    context_phrases: tuple[str, ...] = DEFAULT_CONTEXT_PHRASES
    context_file: str = DEFAULT_CONTEXT_FILE
    max_audio_bytes: int = 1_048_576
    queue_timeout_seconds: float = 10.0
    worker_bin: str = "asr_worker/target/release/asr_worker"
    log_level: str = "INFO"

    @classmethod
    def from_env(cls) -> "VoiceConfig":
        models_raw = _env_str("VOICE_MODELS", ",".join(cls.models))
        models = tuple(item.strip() for item in models_raw.split(",") if item.strip())
        phrases_raw = os.environ.get("VOICE_CONTEXT_PHRASES")
        phrases = (
            cls.context_phrases
            if phrases_raw is None
            else tuple(item.strip() for item in phrases_raw.split(";") if item.strip())
        )
        return cls(
            host=_env_str("VOICE_HOST", cls.host),
            port=_env_int("VOICE_PORT", cls.port, minimum=1),
            models=models or cls.models,
            vad=_env_str("VOICE_VAD", cls.vad),
            language=_env_str("VOICE_LANGUAGE", cls.language).lower(),
            beam=_env_int("VOICE_BEAM", cls.beam, minimum=1),
            cpu_threads=_env_int("VOICE_CPU_THREADS", cls.cpu_threads, minimum=1),
            context_phrases=phrases,
            context_file=_env_str("VOICE_CONTEXT_FILE", cls.context_file),
            max_audio_bytes=_env_int("VOICE_MAX_AUDIO_BYTES", cls.max_audio_bytes, minimum=1024),
            queue_timeout_seconds=_env_float(
                "VOICE_QUEUE_TIMEOUT_SECONDS", cls.queue_timeout_seconds, minimum=0.0
            ),
            worker_bin=_env_str("VOICE_WORKER_BIN", cls.worker_bin),
            log_level=_env_str("VOICE_LOG_LEVEL", cls.log_level).upper(),
        )

    def resolve_path(self, value: str) -> Path:
        path = Path(value).expanduser()
        return path if path.is_absolute() else SERVICE_DIR / path

    def model_name(self) -> str:
        names = ", ".join(Path(model).name.removesuffix(".tzf") for model in self.models)
        return f"tinyasr:{names}"


def _env_str(name: str, default: str) -> str:
    raw = os.environ.get(name)
    return default if raw is None else raw.strip()


def read_context_file(path: Path) -> tuple[str, ...]:
    """Хотворды из файла: одна фраза на строку; пустые строки и #-комментарии пропускаются."""
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return ()
    phrases: list[str] = []
    seen: set[str] = set()
    for raw in lines:
        phrase = raw.strip()
        if not phrase or phrase.startswith("#"):
            continue
        key = phrase.lower()
        if key in seen:
            continue
        seen.add(key)
        phrases.append(phrase)
        if len(phrases) >= CONTEXT_FILE_MAX_PHRASES:
            break
    return tuple(phrases)


def resolve_context_phrases(config: "VoiceConfig") -> tuple[str, ...]:
    """Приоритет хотвордов: env VOICE_CONTEXT_PHRASES > файл VOICE_CONTEXT_FILE > встроенный список."""
    if os.environ.get("VOICE_CONTEXT_PHRASES") is not None:
        return config.context_phrases
    phrases = read_context_file(config.resolve_path(config.context_file))
    return phrases or config.context_phrases


def _env_int(name: str, default: int, *, minimum: int) -> int:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw.strip())
    except ValueError:
        return default
    return value if value >= minimum else default


def _env_float(name: str, default: float, *, minimum: float) -> float:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = float(raw.strip())
    except ValueError:
        return default
    return value if value >= minimum else default


class UnsupportedLanguageError(RuntimeError):
    """Язык не поддерживается загруженной моделью."""


class AsrUnavailableError(RuntimeError):
    """Rust-воркер не запущен, упал или вернул ошибку."""


def decode_audio(data: bytes, sampling_rate: int = SAMPLE_RATE) -> np.ndarray:
    """webm/opus, wav, ogg, flac → float32 PCM 16 кГц mono в [-1, 1] через PyAV."""
    resampler = av.audio.resampler.AudioResampler(
        format="s16", layout="mono", rate=sampling_rate
    )
    fifo = av.audio.fifo.AudioFifo()
    raw = bytearray()
    with av.open(io.BytesIO(data), mode="r", metadata_errors="ignore") as container:
        for frame in _valid_frames(container.decode(audio=0)):
            frame.pts = None
            fifo.write(frame)
            if fifo.samples >= 500_000:
                for out in resampler.resample(fifo.read()):
                    raw.extend(out.to_ndarray().tobytes())
        if fifo.samples > 0:
            for out in resampler.resample(fifo.read()):
                raw.extend(out.to_ndarray().tobytes())
    for out in resampler.resample(None):
        raw.extend(out.to_ndarray().tobytes())
    # PyAV держит часть объектов ресемплера до сборки мусора (память растёт)
    del resampler, fifo
    gc.collect()
    pcm = np.frombuffer(bytes(raw), dtype=np.int16)
    return pcm.astype(np.float32) / 32768.0


def _valid_frames(frames):
    iterator = iter(frames)
    while True:
        try:
            yield next(iterator)
        except StopIteration:
            return
        except av.error.InvalidDataError:
            continue


def _read_exact(stream, size: int) -> bytes:
    data = bytearray()
    while len(data) < size:
        chunk = stream.read(size - len(data))
        if not chunk:
            raise AsrUnavailableError("Воркер распознавания закрыл поток")
        data.extend(chunk)
    return bytes(data)


class AsrClient:
    """Постоянный процесс asr_worker: один запрос за раз (вызывающий держит замок)."""

    def __init__(self, config: VoiceConfig):
        self._config = config
        self._proc: Optional[subprocess.Popen[bytes]] = None
        self._stderr_thread: Optional[threading.Thread] = None
        self.languages: list[str] = []

    @property
    def ready(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def start(self) -> None:
        config = self._config
        worker = config.resolve_path(config.worker_bin)
        if not worker.is_file():
            raise AsrUnavailableError(
                f"Воркер распознавания не собран: {worker} (сборка: cargo build --release в asr_worker)"
            )
        vad_path = config.resolve_path(config.vad)
        if not vad_path.is_file():
            raise AsrUnavailableError(
                f"VAD не найден: {vad_path} (скачать: python download_models.py)"
            )
        model_paths: list[Path] = []
        for model in config.models:
            path = config.resolve_path(model)
            if not path.is_file():
                raise AsrUnavailableError(
                    f"Модель не найдена: {path} (скачать: python download_models.py)"
                )
            model_paths.append(path)

        args = [
            str(worker),
            "--vad",
            str(vad_path),
            "--threads",
            str(config.cpu_threads),
            "--beam",
            str(config.beam),
        ]
        for path in model_paths:
            args += ["--model", str(path)]
        phrases = resolve_context_phrases(config)
        if phrases:
            args += ["--context", ";".join(phrases)]
        logger.info("Хотвордов: %d", len(phrases))

        proc = subprocess.Popen(
            args,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            cwd=str(SERVICE_DIR),
        )
        self._proc = proc
        self._stderr_thread = threading.Thread(
            target=self._pump_stderr, args=(proc,), daemon=True
        )
        self._stderr_thread.start()

        ready = self._read_frame()
        if not ready.get("ready"):
            self.stop()
            raise AsrUnavailableError("Воркер распознавания не подтвердил готовность")
        self.languages = [str(code) for code in ready.get("langs", [])]
        logger.info(
            "Воркер распознавания готов: языки %s, загрузка %s мс",
            ", ".join(self.languages),
            ready.get("load_ms"),
        )

        # Прогрев: 0.5 с тишины — первый реальный запрос не платит за «холодную»
        # инициализацию буферов декодера/энкодера.
        if self.languages:
            try:
                started = time.perf_counter()
                self.transcribe(np.zeros(SAMPLE_RATE // 2, dtype=np.float32), self.languages[0])
                logger.info(
                    "Прогрев воркера: %d мс", round((time.perf_counter() - started) * 1000)
                )
            except Exception:
                logger.warning("Прогрев воркера не удался", exc_info=True)

    def _pump_stderr(self, proc: subprocess.Popen[bytes]) -> None:
        stream = proc.stderr
        if stream is None:
            return
        for line in iter(stream.readline, b""):
            message = line.decode("utf-8", "replace").rstrip()
            if message:
                logger.info("asr_worker: %s", message)
        stream.close()

    def _read_frame(self) -> dict:
        proc = self._proc
        if proc is None or proc.stdout is None:
            raise AsrUnavailableError("Воркер распознавания не запущен")
        header = _read_exact(proc.stdout, 4)
        (length,) = struct.unpack("<I", header)
        payload = _read_exact(proc.stdout, length)
        try:
            parsed = json.loads(payload.decode("utf-8"))
        except ValueError as exc:
            raise AsrUnavailableError("Некорректный ответ воркера распознавания") from exc
        if not isinstance(parsed, dict):
            raise AsrUnavailableError("Некорректный ответ воркера распознавания")
        return parsed

    def _write_request(self, language: str, pcm: np.ndarray) -> None:
        proc = self._proc
        if proc is None or proc.stdin is None:
            raise AsrUnavailableError("Воркер распознавания не запущен")
        lang_bytes = language.encode("utf-8")
        samples = np.ascontiguousarray(pcm, dtype="<f4")
        proc.stdin.write(struct.pack("<I", len(lang_bytes)))
        proc.stdin.write(lang_bytes)
        proc.stdin.write(struct.pack("<I", int(samples.size)))
        proc.stdin.write(samples.tobytes())
        proc.stdin.flush()

    def transcribe(self, pcm: np.ndarray, language: str) -> tuple[str, str, int]:
        if not self.ready:
            self._restart()
        try:
            self._write_request(language, pcm)
            response = self._read_frame()
        except (AsrUnavailableError, OSError, struct.error):
            self._restart()
            self._write_request(language, pcm)
            response = self._read_frame()

        if not response.get("ok"):
            code = response.get("error")
            message = str(response.get("message") or "Ошибка распознавания")
            if code == "invalid_language":
                raise UnsupportedLanguageError(message)
            if code == "audio_too_large":
                raise ValueError(message)
            raise AsrUnavailableError(message)

        text = str(response.get("text") or "")
        detected = str(response.get("lang") or language)
        worker_ms = int(response.get("ms") or 0)
        return text, detected, worker_ms

    def _restart(self) -> None:
        logger.warning("Воркер распознавания недоступен — перезапускаю")
        self.stop()
        self.start()

    def stop(self) -> None:
        proc = self._proc
        self._proc = None
        self.languages = []
        if proc is None:
            return
        try:
            if proc.stdin is not None:
                proc.stdin.close()
        except OSError:
            pass
        try:
            proc.terminate()
            proc.wait(timeout=5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass


def error_json(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error": {"code": code, "message": message}},
    )


def create_app(
    config: Optional[VoiceConfig] = None,
    asr_factory: Optional[Callable[[VoiceConfig], object]] = None,
) -> FastAPI:
    cfg = config or VoiceConfig.from_env()
    logging.basicConfig(
        level=getattr(logging, cfg.log_level, logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.transcribe_lock = threading.Lock()
        factory = asr_factory or AsrClient
        asr = factory(cfg)
        asr.start()
        app.state.asr = asr
        logger.info(
            "Распознавание готово: %s (языки: %s)",
            cfg.model_name(),
            ", ".join(getattr(asr, "languages", [])),
        )
        yield
        asr.stop()
        app.state.asr = None

    app = FastAPI(
        title="voice-to-text",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    app.state.config = cfg
    app.state.asr = None
    app.state.transcribe_lock = threading.Lock()

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(_request: Request, exc: RequestValidationError):
        logger.info("Некорректный запрос: %s", exc.errors())
        return error_json(400, "invalid_request", "Ожидается multipart/form-data с полем audio")

    @app.get("/health")
    def health():
        asr = app.state.asr
        if asr is None:
            return JSONResponse(
                status_code=503,
                content={"status": "starting", "model": cfg.model_name(), "ready": False},
            )
        return {
            "status": "ok",
            "model": cfg.model_name(),
            "ready": True,
            "languages": list(getattr(asr, "languages", [])),
        }

    @app.post("/transcribe")
    def transcribe(
        request: Request,
        audio: UploadFile = File(...),
        language: Optional[str] = Form(None),
    ):
        asr = request.app.state.asr
        if asr is None:
            return error_json(503, "model_not_ready", "Распознавание ещё не готово")

        data = audio.file.read(cfg.max_audio_bytes + 1)
        if not data:
            return error_json(400, "invalid_audio", "Пустой аудиофайл")
        if len(data) > cfg.max_audio_bytes:
            return error_json(413, "audio_too_large", "Аудио слишком большое")

        requested = (language or "").strip().lower()
        if requested and not LANGUAGE_PATTERN.match(requested):
            return error_json(400, "invalid_language", "Некорректный код языка")
        resolved_language = requested or cfg.language or "ru"

        try:
            pcm = decode_audio(data)
        except Exception:
            logger.exception("Не удалось декодировать аудио (bytes=%d)", len(data))
            return error_json(400, "invalid_audio", "Не удалось декодировать аудио")
        if pcm.size == 0:
            return error_json(400, "invalid_audio", "В аудио нет звука")

        lock: threading.Lock = request.app.state.transcribe_lock
        if not lock.acquire(timeout=cfg.queue_timeout_seconds):
            return error_json(429, "busy", "Сервис распознавания занят")

        try:
            started = time.perf_counter()
            try:
                text, detected, worker_ms = asr.transcribe(pcm, resolved_language)
            except UnsupportedLanguageError as exc:
                return error_json(400, "invalid_language", str(exc))
            except ValueError as exc:
                return error_json(413, "audio_too_large", str(exc))
            except AsrUnavailableError as exc:
                logger.error("Ошибка распознавания: %s", exc)
                return error_json(503, "model_not_ready", "Сервис распознавания недоступен")
            elapsed_ms = int(round((time.perf_counter() - started) * 1000))
        finally:
            lock.release()

        text = " ".join(text.split())
        audio_ms = int(round(pcm.size * 1000 / SAMPLE_RATE))
        logger.info(
            "transcribe: bytes=%d language=%s audio_ms=%d elapsed_ms=%d worker_ms=%d chars=%d",
            len(data),
            detected,
            audio_ms,
            elapsed_ms,
            worker_ms,
            len(text),
        )
        return {
            "text": text,
            "language": detected,
            "duration_ms": audio_ms,
            "elapsed_ms": elapsed_ms,
        }

    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    cfg = VoiceConfig.from_env()
    uvicorn.run(
        app,
        host=cfg.host,
        port=cfg.port,
        log_level=cfg.log_level.lower(),
        access_log=False,
    )
