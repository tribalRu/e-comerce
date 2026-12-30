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
  /** RMS (0..1) выше порога считается речью. */
  rmsThreshold?: number;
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
 * принимается за речь и сбрасывается.
 */
export function createSilenceDetector(options: SilenceDetectorOptions = {}): SilenceDetector {
  const rmsThreshold = options.rmsThreshold ?? 0.02;
  const speechMs = options.speechMs ?? 300;
  const silenceMs = options.silenceMs ?? 1200;
  const noSpeechMs = options.noSpeechMs ?? 4000;
  const maxMs = options.maxMs ?? 12000;

  let startedAt: number | null = null;
  let previousAt: number | null = null;
  let loudMs = 0;
  let lastLoudAt: number | null = null;

  return {
    feed(rms, nowMs) {
      if (startedAt === null) startedAt = nowMs;
      if (nowMs - startedAt >= maxMs) return "stop";

      if (rms >= rmsThreshold) {
        if (previousAt !== null) loudMs += Math.max(0, nowMs - previousAt);
        lastLoudAt = nowMs;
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
