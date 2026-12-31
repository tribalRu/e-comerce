// Голосовой ввод в поиске: чистые помощники без DOM и серверных зависимостей.
// Используются и на клиенте (хук useVoiceSearch), и в API-маршруте
// /api/voice/transcribe, и в контрактных тестах.

/** Максимальный размер аудио, который принимает маршрут распознавания. */
export const VOICE_MAX_AUDIO_BYTES = 1024 * 1024;

/** Длина поискового запроса — как в buildFtsQuery (src/lib/search.ts). */
export const VOICE_MAX_QUERY_LENGTH = 200;

/** Короче этого речь — скорее шум/клик, чем запрос: аудио на сервер не отправляем. */
export const VOICE_MIN_SPEECH_MS = 350;

const EDGE_PUNCTUATION = /^[\s.,!?;:…«»"„“”'’()\-]+|[\s.,!?;:…«»"„“”'’()\-]+$/g;

/** Числительные: tinyasr пишет числа словами, а в названиях товаров они цифрами («30 см»). */
const NUMBER_WORDS: Record<string, number> = {
  ноль: 0,
  один: 1,
  одна: 1,
  одно: 1,
  два: 2,
  две: 2,
  двух: 2,
  три: 3,
  трёх: 3,
  трех: 3,
  четыре: 4,
  четырёх: 4,
  четырех: 4,
  пять: 5,
  пяти: 5,
  шесть: 6,
  шести: 6,
  семь: 7,
  семи: 7,
  восемь: 8,
  восьми: 8,
  девять: 9,
  девяти: 9,
  десять: 10,
  десяти: 10,
  одиннадцать: 11,
  двенадцать: 12,
  тринадцать: 13,
  четырнадцать: 14,
  пятнадцать: 15,
  шестнадцать: 16,
  семнадцать: 17,
  восемнадцать: 18,
  девятнадцать: 19,
  двадцать: 20,
  тридцать: 30,
  сорок: 40,
  пятьдесят: 50,
  шестьдесят: 60,
  семьдесят: 70,
  восемьдесят: 80,
  девяносто: 90,
  сто: 100,
  двести: 200,
  триста: 300,
  четыреста: 400,
  пятьсот: 500,
  шестьсот: 600,
  семьсот: 700,
  восемьсот: 800,
  девятьсот: 900,
};

/** Единицы измерения, которые в каталоге пишут сокращённо. */
const UNIT_WORDS: Record<string, string> = {
  сантиметр: "см",
  сантиметра: "см",
  сантиметров: "см",
  сантиметры: "см",
  миллиметр: "мм",
  миллиметра: "мм",
  миллиметров: "мм",
};

interface NumberToken {
  value: number;
  /** «один/одна/одно» — слово-числительное только в паре с другим числительным. */
  single: boolean;
}

function parseNumberToken(token: string): NumberToken | null {
  const word = token.toLowerCase().replace(EDGE_PUNCTUATION, "");
  const value = NUMBER_WORDS[word];
  if (value === undefined) return null;
  return { value, single: word === "один" || word === "одна" || word === "одно" };
}

/** «тридцать сантиметров» → «30 см», «двадцать три» → «23». */
function normalizeSpokenNumbers(text: string): string {
  const tokens = text.split(" ");
  const result: string[] = [];
  let index = 0;
  while (index < tokens.length) {
    const first = parseNumberToken(tokens[index]);
    if (!first) {
      result.push(tokens[index]);
      index += 1;
      continue;
    }
    const sequence: NumberToken[] = [first];
    let next = index + 1;
    while (next < tokens.length) {
      const parsed = parseNumberToken(tokens[next]);
      if (!parsed) break;
      sequence.push(parsed);
      next += 1;
    }
    if (sequence.length === 1 && first.single) {
      // «один набор» — это не число: оставляем слово, чтобы не ломать поиск
      result.push(tokens[index]);
    } else {
      result.push(String(sequence.reduce((sum, item) => sum + item.value, 0)));
    }
    index = next;
  }
  return result.join(" ");
}

function normalizeUnits(text: string): string {
  return text
    .split(" ")
    .map((token) => {
      const word = token.toLowerCase().replace(EDGE_PUNCTUATION, "");
      return UNIT_WORDS[word] ?? token;
    })
    .join(" ");
}

/**
 * Текст распознавания → поисковый запрос: схлопываем пробелы, снимаем пунктуацию
 * по краям (модель ставит запятые и точку в конце), переводим числа словами в
 * цифры и единицы измерения в сокращения каталога, ограничиваем длину.
 */
export function cleanVoiceQuery(raw: string): string {
  const collapsed = raw.replace(/\s+/g, " ").trim().replace(EDGE_PUNCTUATION, "");
  const normalized = normalizeUnits(normalizeSpokenNumbers(collapsed));
  return normalized
    .slice(0, VOICE_MAX_QUERY_LENGTH)
    .replace(EDGE_PUNCTUATION, "")
    .trim();
}

const VOICE_MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/ogg;codecs=opus",
  "audio/mp4",
  "audio/webm",
] as const;

/** Первый поддерживаемый браузером формат записи (opus предпочтителен: ~32 кбит/с). */
export function pickVoiceMimeType(isSupported: (mimeType: string) => boolean): string {
  for (const mimeType of VOICE_MIME_CANDIDATES) {
    if (isSupported(mimeType)) return mimeType;
  }
  return "";
}

/** Почему голосовой ввод не может работать в этом окружении. */
export type VoiceUnavailableReason = "insecure" | "unsupported";

export interface VoiceEnvironment {
  /** Страница открыта в защищённом контексте (HTTPS или localhost). */
  isSecureContext: boolean;
  /** Есть ли navigator.mediaDevices.getUserMedia. */
  hasGetUserMedia: boolean;
  /** Есть ли MediaRecorder. */
  hasMediaRecorder: boolean;
  isTypeSupported: (mimeType: string) => boolean;
}

/**
 * Проверка возможностей браузера: null — можно записывать; "insecure" —
 * страница открыта не по HTTPS (браузер не даст микрофон); "unsupported" —
 * браузер не умеет записывать звук в подходящем формате.
 */
export function detectVoiceSupport(environment: VoiceEnvironment): VoiceUnavailableReason | null {
  if (!environment.isSecureContext) return "insecure";
  if (!environment.hasGetUserMedia || !environment.hasMediaRecorder) return "unsupported";
  return pickVoiceMimeType(environment.isTypeSupported) === "" ? "unsupported" : null;
}

export interface SilenceDetectorOptions {
  /** Начальный порог громкости речи (RMS 0..1) — обычная комната. */
  rmsThreshold?: number;
  /** Во сколько раз речь должна быть громче шумового фона. */
  noiseRatio?: number;
  /** Нижняя граница адаптивного порога (очень тихая комната). */
  minThreshold?: number;
  /** Верхняя граница адаптивного порога (очень шумная комната). */
  maxThreshold?: number;
  /** Сколько речи должно накопиться, чтобы тишина считалась концом фразы. */
  speechMs?: number;
  /** Пауза после речи, после которой запись останавливается. */
  silenceMs?: number;
  /** Столько тишины в начале — и запись останавливается (пользователь молчит). */
  noSpeechMs?: number;
  /** Жёсткий предел длительности фразы. */
  maxMs?: number;
}

export type SilenceVerdict = "continue" | "stop";

export interface SilenceDetector {
  feed(rms: number, nowMs: number): SilenceVerdict;
  /** Накопленная длительность речи (мс) — чтобы отсечь слишком короткие фразы. */
  speechMs(): number;
}

/**
 * Конечный автомат авто-остановки записи: подаём RMS сигнала и метку времени
 * (мс), получаем «продолжать» или «остановить». Короткий шум (клик) не
 * принимается за речь и сбрасывается. Порог речи подстраивается под шумовой
 * фон (медленное среднее по тихим отсчётам): в шумной комнате пауза после
 * фразы всё равно определяется, а в тихой ловится и тихая речь.
 */
export function createSilenceDetector(options: SilenceDetectorOptions = {}): SilenceDetector {
  const rmsThreshold = options.rmsThreshold ?? 0.03;
  const noiseRatio = options.noiseRatio ?? 3;
  const minThreshold = options.minThreshold ?? 0.012;
  const maxThreshold = options.maxThreshold ?? 0.08;
  const speechMs = options.speechMs ?? 250;
  const silenceMs = options.silenceMs ?? 1200;
  const noSpeechMs = options.noSpeechMs ?? 3000;
  const maxMs = options.maxMs ?? 10_000;

  let startedAt: number | null = null;
  let previousAt: number | null = null;
  let loudMs = 0;
  let lastLoudAt: number | null = null;
  // Шумовой фон: стартует так, чтобы начальный порог был rmsThreshold,
  // и обновляется только на тихих отсчётах — речь не задирает порог.
  let noiseFloor = rmsThreshold / noiseRatio;

  const isSpeechLevel = (rms: number): boolean => {
    const threshold = Math.min(maxThreshold, Math.max(minThreshold, noiseFloor * noiseRatio));
    return rms >= threshold;
  };

  return {
    feed(rms, nowMs) {
      if (startedAt === null) startedAt = nowMs;
      if (nowMs - startedAt >= maxMs) return "stop";

      if (isSpeechLevel(rms)) {
        if (previousAt !== null) loudMs += Math.max(0, nowMs - previousAt);
        lastLoudAt = nowMs;
      } else {
        noiseFloor = noiseFloor * 0.88 + rms * 0.12;
      }
      previousAt = nowMs;

      if (lastLoudAt === null) {
        return nowMs - startedAt >= noSpeechMs ? "stop" : "continue";
      }
      const quietMs = nowMs - lastLoudAt;
      if (quietMs >= silenceMs) {
        if (loudMs >= speechMs) return "stop";
        // Короткий шум, а не речь — сбрасываем и ждём настоящую фразу.
        loudMs = 0;
        lastLoudAt = null;
      }
      return "continue";
    },
    speechMs() {
      return loudMs;
    },
  };
}
