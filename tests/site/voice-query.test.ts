import { describe, expect, it } from "vitest";
import {
  VOICE_MAX_QUERY_LENGTH,
  cleanVoiceQuery,
  createSilenceDetector,
  detectVoiceSupport,
  pickVoiceMimeType,
} from "@/lib/voice";

describe("cleanVoiceQuery", () => {
  it("снимает пунктуацию по краям и схлопывает пробелы", () => {
    expect(cleanVoiceQuery("  Кукла   Барби,  розовая! ")).toBe("Кукла Барби, розовая");
    expect(cleanVoiceQuery("«Монстер Хай».")).toBe("Монстер Хай");
    expect(cleanVoiceQuery("...кукла...")).toBe("кукла");
  });

  it("сохраняет внутренние дефисы и запятые", () => {
    expect(cleanVoiceQuery("кукла барби, набор - аксессуары")).toBe(
      "кукла барби, набор - аксессуары",
    );
  });

  it("ограничивает длину запроса", () => {
    const long = cleanVoiceQuery(`  ${"а".repeat(500)}!  `);
    expect(long).toHaveLength(VOICE_MAX_QUERY_LENGTH);
  });

  it("пустая строка и одна пунктуация → пусто", () => {
    expect(cleanVoiceQuery("")).toBe("");
    expect(cleanVoiceQuery(" ... !!! ")).toBe("");
  });
});

describe("pickVoiceMimeType", () => {
  it("предпочитает webm/opus", () => {
    const picked = pickVoiceMimeType((mime) => mime === "audio/webm;codecs=opus" || mime === "audio/mp4");
    expect(picked).toBe("audio/webm;codecs=opus");
  });

  it("падает на mp4, если opus не поддерживается (Safari)", () => {
    const picked = pickVoiceMimeType((mime) => mime === "audio/mp4");
    expect(picked).toBe("audio/mp4");
  });

  it("пусто, если браузер не умеет записывать аудио", () => {
    expect(pickVoiceMimeType(() => false)).toBe("");
  });
});

describe("detectVoiceSupport", () => {
  const supportedEnv = {
    isSecureContext: true,
    hasGetUserMedia: true,
    hasMediaRecorder: true,
    isTypeSupported: (mime: string) => mime === "audio/webm;codecs=opus",
  };

  it("null, когда окружение поддерживает запись", () => {
    expect(detectVoiceSupport(supportedEnv)).toBeNull();
  });

  it("insecure на HTTP-странице (браузер не даст микрофон)", () => {
    expect(
      detectVoiceSupport({
        ...supportedEnv,
        isSecureContext: false,
        hasGetUserMedia: false,
      }),
    ).toBe("insecure");
  });

  it("unsupported без getUserMedia, MediaRecorder или подходящего формата", () => {
    expect(detectVoiceSupport({ ...supportedEnv, hasGetUserMedia: false })).toBe("unsupported");
    expect(detectVoiceSupport({ ...supportedEnv, hasMediaRecorder: false })).toBe("unsupported");
    expect(detectVoiceSupport({ ...supportedEnv, isTypeSupported: () => false })).toBe("unsupported");
  });
});

describe("createSilenceDetector", () => {
  it("останавливается, если пользователь молчит noSpeechMs", () => {
    const detector = createSilenceDetector();
    expect(detector.feed(0, 0)).toBe("continue");
    expect(detector.feed(0, 3900)).toBe("continue");
    expect(detector.feed(0, 4000)).toBe("stop");
  });

  it("останавливается после паузы silenceMs после речи", () => {
    const detector = createSilenceDetector();
    // ~400 мс речи
    expect(detector.feed(0.1, 0)).toBe("continue");
    expect(detector.feed(0.1, 100)).toBe("continue");
    expect(detector.feed(0.1, 200)).toBe("continue");
    expect(detector.feed(0.1, 300)).toBe("continue");
    expect(detector.feed(0.1, 400)).toBe("continue");
    // пауза
    expect(detector.feed(0, 1500)).toBe("continue");
    expect(detector.feed(0, 1600)).toBe("stop");
  });

  it("короткий шум не считается речью и сбрасывается", () => {
    const detector = createSilenceDetector();
    expect(detector.feed(0.1, 0)).toBe("continue");
    expect(detector.feed(0, 200)).toBe("continue");
    expect(detector.feed(0, 1300)).toBe("continue");
    // После сброса работает лимит «молчания в начале»
    expect(detector.feed(0, 4000)).toBe("stop");
  });

  it("останавливается по жёсткому пределу maxMs даже во время речи", () => {
    const detector = createSilenceDetector();
    expect(detector.feed(0.1, 0)).toBe("continue");
    expect(detector.feed(0.1, 11500)).toBe("continue");
    expect(detector.feed(0.1, 12000)).toBe("stop");
  });
});
