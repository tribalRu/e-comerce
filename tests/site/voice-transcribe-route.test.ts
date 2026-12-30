import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/voice/transcribe/route";
import { db } from "@/lib/db";
import { FakeVoice } from "./helpers/fake-voice";

const originalVoiceUrl = process.env.VOICE_SERVICE_URL;
const originalTimeout = process.env.VOICE_TIMEOUT_MS;

let fake: FakeVoice;
let ipCounter = 0;

/** Уникальный IP на запрос: лимитер в маршруте живёт на уровне модуля. */
function nextIp(): string {
  ipCounter += 1;
  return `10.1.${Math.floor(ipCounter / 250)}.${(ipCounter % 249) + 1}`;
}

function voiceRequest(options: {
  audio?: Blob;
  includeAudio?: boolean;
  language?: string;
  ip?: string;
}): NextRequest {
  const form = new FormData();
  if (options.includeAudio !== false) {
    const audio = options.audio ?? new Blob([new Uint8Array(16)], { type: "audio/webm" });
    form.append("audio", audio, "voice.webm");
  }
  if (options.language !== undefined) form.append("language", options.language);
  return new NextRequest("http://localhost:3000/api/voice/transcribe", {
    method: "POST",
    headers: { "x-real-ip": options.ip ?? nextIp() },
    body: form,
  });
}

async function errorCode(response: Response): Promise<string> {
  const body = (await response.json()) as { error?: { code?: string } };
  return body.error?.code ?? "";
}

function resetVoiceEnv(): void {
  process.env.VOICE_SERVICE_URL = fake.url;
  delete process.env.VOICE_TIMEOUT_MS;
}

beforeAll(async () => {
  fake = await FakeVoice.start();
  resetVoiceEnv();
});

afterEach(() => {
  fake.setResponse({ text: "Кукла Барби, розовая.", language: "ru" });
  resetVoiceEnv();
});

afterAll(async () => {
  await fake.stop();
  await db.siteSettings.updateMany({ where: { id: 1 }, data: { voiceSearchEnabled: true } });
  if (originalVoiceUrl === undefined) delete process.env.VOICE_SERVICE_URL;
  else process.env.VOICE_SERVICE_URL = originalVoiceUrl;
  if (originalTimeout === undefined) delete process.env.VOICE_TIMEOUT_MS;
  else process.env.VOICE_TIMEOUT_MS = originalTimeout;
});

describe("POST /api/voice/transcribe", () => {
  it("распознаёт аудио и возвращает очищенный текст", async () => {
    const response = await POST(voiceRequest({}));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "Кукла Барби, розовая", language: "ru" });

    const requests = fake.getRequests();
    const last = requests[requests.length - 1];
    expect(last.method).toBe("POST");
    expect(last.path).toBe("/transcribe");
    expect(last.contentType).toContain("multipart/form-data");
    expect(last.body).toContain('name="audio"');
    expect(last.body).toContain('filename="voice.webm"');
  });

  it("прокидывает язык в сайдкар", async () => {
    const response = await POST(voiceRequest({ language: "EN" }));
    expect(response.status).toBe(200);

    const requests = fake.getRequests();
    const last = requests[requests.length - 1];
    expect(last.body).toContain('name="language"');
    expect(last.body).toContain("\r\n\r\nen\r\n");
  });

  it("некорректный код языка → 400 INVALID_LANGUAGE", async () => {
    const response = await POST(voiceRequest({ language: "russian!" }));
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("INVALID_LANGUAGE");
  });

  it("без поля audio → 400 INVALID_AUDIO", async () => {
    const response = await POST(voiceRequest({ includeAudio: false }));
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("INVALID_AUDIO");
  });

  it("не аудиофайл → 400 INVALID_AUDIO", async () => {
    const response = await POST(
      voiceRequest({ audio: new Blob(["text"], { type: "text/plain" }) }),
    );
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("INVALID_AUDIO");
  });

  it("пустой файл → 400 INVALID_AUDIO", async () => {
    const response = await POST(
      voiceRequest({ audio: new Blob([], { type: "audio/webm" }) }),
    );
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("INVALID_AUDIO");
  });

  it("аудио больше 1 МБ → 413 AUDIO_TOO_LARGE", async () => {
    const big = new Blob([new Uint8Array(1024 * 1024 + 1)], { type: "audio/webm" });
    const response = await POST(voiceRequest({ audio: big }));
    expect(response.status).toBe(413);
    expect(await errorCode(response)).toBe("AUDIO_TOO_LARGE");
  });

  it("пустой текст от сайдкара → 422 EMPTY", async () => {
    fake.setResponse({ text: " ... ", language: "ru" });
    const response = await POST(voiceRequest({}));
    expect(response.status).toBe(422);
    expect(await errorCode(response)).toBe("EMPTY");
  });

  it("ошибка сайдкара 500 → 503 VOICE_UNAVAILABLE", async () => {
    fake.setResponse({ error: { code: "boom", message: "сломалось" } }, { status: 500 });
    const response = await POST(voiceRequest({}));
    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe("VOICE_UNAVAILABLE");
  });

  it("сайдкар занят (429) → 503 VOICE_BUSY", async () => {
    fake.setResponse({ error: { code: "busy", message: "занят" } }, { status: 429 });
    const response = await POST(voiceRequest({}));
    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe("VOICE_BUSY");
  });

  it("слишком большое аудио от сайдкара (413) → 413 AUDIO_TOO_LARGE", async () => {
    fake.setResponse({ error: { code: "audio_too_large", message: "большое" } }, { status: 413 });
    const response = await POST(voiceRequest({}));
    expect(response.status).toBe(413);
    expect(await errorCode(response)).toBe("AUDIO_TOO_LARGE");
  });

  it("сайдкар недоступен → 503 VOICE_UNAVAILABLE", async () => {
    process.env.VOICE_SERVICE_URL = "http://127.0.0.1:41995";
    const response = await POST(voiceRequest({}));
    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe("VOICE_UNAVAILABLE");
  });

  it("таймаут сайдкара → 504 VOICE_TIMEOUT", async () => {
    fake.setResponse({ text: "Кукла", language: "ru" }, { delayMs: 300 });
    process.env.VOICE_TIMEOUT_MS = "50";
    const response = await POST(voiceRequest({}));
    expect(response.status).toBe(504);
    expect(await errorCode(response)).toBe("VOICE_TIMEOUT");
  });

  it("седьмой запрос в минуту с одного IP → 429 RATE_LIMITED", async () => {
    const ip = "10.200.0.1";
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const accepted = await POST(voiceRequest({ ip }));
      expect(accepted.status).toBe(200);
    }
    const limited = await POST(voiceRequest({ ip }));
    expect(limited.status).toBe(429);
    expect(await errorCode(limited)).toBe("RATE_LIMITED");
  });

  it("голосовой поиск выключен в настройках → 404 NOT_FOUND", async () => {
    await db.siteSettings.upsert({
      where: { id: 1 },
      update: { voiceSearchEnabled: false },
      create: { id: 1, voiceSearchEnabled: false },
    });
    try {
      const response = await POST(voiceRequest({}));
      expect(response.status).toBe(404);
      expect(await errorCode(response)).toBe("NOT_FOUND");
    } finally {
      await db.siteSettings.update({ where: { id: 1 }, data: { voiceSearchEnabled: true } });
    }
  });
});
