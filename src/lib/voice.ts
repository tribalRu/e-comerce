// Голосовой ввод в поиске: чистые помощники без DOM и серверных зависимостей.
// Используются и на клиенте (хук useVoiceSearch), и в API-маршруте
// /api/voice/transcribe, и в контрактных тестах.

/** Максимальный размер аудио, который принимает маршрут распознавания. */
export const VOICE_MAX_AUDIO_BYTES = 1024 * 1024;

/** Длина поискового запроса — как в buildFtsQuery (src/lib/search.ts). */
export const VOICE_MAX_QUERY_LENGTH = 200;

const EDGE_PUNCTUATION = /^[\s.,!?;:…«»"„“”'’()\-]+|[\s.,!?;:…«»"„“”'’()\-]+$/g;

/**
 * Текст от Whisper → поисковый запрос: схлопываем пробелы, снимаем пунктуацию
 * по краям (модель ставит запятые и точку в конце), ограничиваем длину.
 */
export function cleanVoiceQuery(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(EDGE_PUNCTUATION, "")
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
  const silenceMs = options.silenceMs ?? 1000;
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
  };
}
