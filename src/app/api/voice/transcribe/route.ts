// POST /api/voice/transcribe — голосовой поиск: аудио от браузера → текст из
// Whisper-сайдкара (services/voice-to-text, 127.0.0.1:3004).
//
// Маршрут публичный (поиском пользуются без входа), поэтому закрыт лимитом
// 6 запросов/мин на IP ближайшего прокси и размером аудио ≤ 1 МБ. Аудио не
// сохраняется и не логируется; наружу отдаётся только текст.
//
// Ответы:
//   200 { text, language }
//   400 { error: { code: INVALID_BODY | INVALID_AUDIO | INVALID_LANGUAGE } }
//   404 { error: { code: NOT_FOUND } }  — голосовой поиск выключен в админке
//   413 { error: { code: AUDIO_TOO_LARGE | PAYLOAD_TOO_LARGE } }
//   422 { error: { code: EMPTY } }      — речь не распознана
//   429 { error: { code: RATE_LIMITED } }
//   503 { error: { code: VOICE_UNAVAILABLE | VOICE_BUSY } }
//   504 { error: { code: VOICE_TIMEOUT } }

import { NextResponse, type NextRequest } from "next/server";
import { nearestProxyIp } from "@/lib/access-control";
import { db } from "@/lib/db";
import { VOICE_MAX_AUDIO_BYTES, cleanVoiceQuery } from "@/lib/voice";

export const runtime = "nodejs";

const DEFAULT_VOICE_URL = "http://127.0.0.1:3004";
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 60_000;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 6;
/** Запас на multipart-обёртку поверх самого файла. */
const MULTIPART_SLACK_BYTES = 64 * 1024;
const LANGUAGE_PATTERN = /^[a-z]{2,3}$/;

function voiceServiceUrl(): string {
  return (process.env.VOICE_SERVICE_URL ?? DEFAULT_VOICE_URL).replace(/\/+$/, "");
}

function voiceTimeoutMs(): number {
  const raw = process.env.VOICE_TIMEOUT_MS;
  if (typeof raw !== "string" || raw.trim() === "") return DEFAULT_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(Math.floor(parsed), MAX_TIMEOUT_MS);
}

function voiceError(status: number, code: string, message: string): NextResponse {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { "cache-control": "no-store" } },
  );
}

// Лимит запросов на IP ближайшего прокси (X-Real-IP) — как у входа в админку
// (src/lib/admin-auth.ts): ключ нельзя подменить через CF-Connecting-IP.
const requestLog = new Map<string, number[]>();

function takeVoiceRequestSlot(request: Request): boolean {
  const ip = nearestProxyIp(request) ?? "unknown";
  const now = Date.now();
  const recent = (requestLog.get(ip) ?? []).filter((time) => now - time < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQUESTS) {
    requestLog.set(ip, recent);
    return false;
  }
  recent.push(now);
  requestLog.set(ip, recent);

  // Не даём карте расти бесконечно на долгоживущем процессе
  if (requestLog.size > 5000) {
    for (const [key, times] of requestLog) {
      if (times.every((time) => now - time >= RATE_WINDOW_MS)) {
        requestLog.delete(key);
      }
    }
  }
  return true;
}

/** Флаг из админки; строка настроек ещё не создана — голосовой поиск включён. */
async function voiceSearchEnabled(): Promise<boolean> {
  try {
    const settings = await db.siteSettings.findUnique({
      where: { id: 1 },
      select: { voiceSearchEnabled: true },
    });
    return settings?.voiceSearchEnabled ?? true;
  } catch {
    return true;
  }
}

export async function POST(request: NextRequest) {
  const declared = Number(request.headers.get("content-length"));
  if (
    Number.isFinite(declared) &&
    declared > VOICE_MAX_AUDIO_BYTES + MULTIPART_SLACK_BYTES
  ) {
    return voiceError(413, "PAYLOAD_TOO_LARGE", "Аудио слишком большое");
  }

  if (!takeVoiceRequestSlot(request)) {
    return voiceError(429, "RATE_LIMITED", "Слишком много запросов — попробуйте через минуту");
  }

  if (!(await voiceSearchEnabled())) {
    return voiceError(404, "NOT_FOUND", "Голосовой поиск отключён");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return voiceError(400, "INVALID_BODY", "Ожидается multipart/form-data с полем audio");
  }

  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) {
    return voiceError(400, "INVALID_AUDIO", "Поле audio должно содержать непустой аудиофайл");
  }
  const audioType = typeof audio.type === "string" ? audio.type.toLowerCase() : "";
  if (!audioType.startsWith("audio/")) {
    return voiceError(400, "INVALID_AUDIO", "Допускаются только аудиофайлы");
  }
  if (audio.size > VOICE_MAX_AUDIO_BYTES) {
    return voiceError(413, "AUDIO_TOO_LARGE", "Аудио слишком большое");
  }

  const languageRaw = form.get("language");
  const language = typeof languageRaw === "string" ? languageRaw.trim().toLowerCase() : "";
  if (language && !LANGUAGE_PATTERN.test(language)) {
    return voiceError(400, "INVALID_LANGUAGE", "Некорректный код языка");
  }

  const forward = new FormData();
  const filename = audio instanceof File && audio.name ? audio.name : "voice.webm";
  forward.append("audio", audio, filename);
  if (language) forward.append("language", language);

  let response: Response;
  try {
    response = await fetch(`${voiceServiceUrl()}/transcribe`, {
      method: "POST",
      body: forward,
      cache: "no-store",
      signal: AbortSignal.timeout(voiceTimeoutMs()),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      return voiceError(504, "VOICE_TIMEOUT", "Сервис распознавания не успел ответить");
    }
    return voiceError(503, "VOICE_UNAVAILABLE", "Голосовой поиск временно недоступен");
  }

  if (response.status === 413) {
    return voiceError(413, "AUDIO_TOO_LARGE", "Аудио слишком большое");
  }
  if (response.status === 429) {
    return voiceError(503, "VOICE_BUSY", "Сервис распознавания занят — попробуйте через пару секунд");
  }
  if (response.status === 400 || response.status === 422) {
    return voiceError(400, "INVALID_AUDIO", "Не удалось распознать аудио");
  }
  if (!response.ok) {
    return voiceError(503, "VOICE_UNAVAILABLE", "Голосовой поиск временно недоступен");
  }

  const payload = (await response.json().catch(() => null)) as
    | { text?: unknown; language?: unknown }
    | null;
  const rawText = typeof payload?.text === "string" ? payload.text : "";
  const text = cleanVoiceQuery(rawText);
  if (!text) {
    return voiceError(422, "EMPTY", "Не удалось распознать речь");
  }
  const detected = typeof payload?.language === "string" ? payload.language : language || null;

  return NextResponse.json(
    { text, language: detected },
    { headers: { "cache-control": "no-store" } },
  );
}
