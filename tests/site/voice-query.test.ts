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
    expect(detector.feed(0, 2900)).toBe("continue");
    expect(detector.feed(0, 3000)).toBe("stop");
  });

  it("останавливается после паузы silenceMs после речи", () => {
    const detector = createSilenceDetector();
    // ~400 мс речи
    expect(detector.feed(0.1, 0)).toBe("continue");
    expect(detector.feed(0.1, 100)).toBe("continue");
    expect(detector.feed(0.1, 200)).toBe("continue");
    expect(detector.feed(0.1, 300)).toBe("continue");
    expect(detector.feed(0.1, 400)).toBe("continue");
    // пауза: на 900 мс ещё слушаем, на 1000 мс останавливаемся
    expect(detector.feed(0, 1300)).toBe("continue");
    expect(detector.feed(0, 1400)).toBe("stop");
  });

  it("короткий шум не считается речью и сбрасывается", () => {
    const detector = createSilenceDetector();
    expect(detector.feed(0.1, 0)).toBe("continue");
    expect(detector.feed(0.1, 100)).toBe("continue");
    // пауза 1000 мс: речи накопилось 100 мс < speechMs — сброс, не стоп
    expect(detector.feed(0, 1100)).toBe("continue");
    // После сброса работает лимит «молчания в начале»
    expect(detector.feed(0, 3000)).toBe("stop");
  });

  it("останавливается по жёсткому пределу maxMs даже во время речи", () => {
    const detector = createSilenceDetector();
    expect(detector.feed(0.1, 0)).toBe("continue");
    expect(detector.feed(0.1, 9900)).toBe("continue");
    expect(detector.feed(0.1, 10000)).toBe("stop");
  });

  it("в тихой комнате порог опускается до тихой речи", () => {
    const detector = createSilenceDetector();
    // 1 с фонового шума (RMS 0.004): адаптивный порог уходит вниз
    for (let t = 0; t <= 1000; t += 100) {
      expect(detector.feed(0.004, t)).toBe("continue");
    }
    // тихая речь (0.02) теперь распознаётся как речь
    expect(detector.feed(0.02, 1100)).toBe("continue");
    expect(detector.feed(0.02, 1300)).toBe("continue");
    expect(detector.feed(0.02, 1400)).toBe("continue");
    // пауза 1 с — стоп
    expect(detector.feed(0.004, 2400)).toBe("stop");
  });

  it("в шумной комнате фон не считается речью, а пауза после фразы останавливает запись", () => {
    const detector = createSilenceDetector();
    // фон 0.02 ниже начального порога 0.03: порог поднимается за шумом
    for (let t = 0; t <= 2000; t += 100) {
      expect(detector.feed(0.02, t)).toBe("continue");
    }
    // речь 0.15 громче адаптированного порога
    expect(detector.feed(0.15, 2100)).toBe("continue");
    expect(detector.feed(0.15, 2300)).toBe("continue");
    expect(detector.feed(0.15, 2400)).toBe("continue");
    // возврат к фону 0.02 — это уже тишина, стоп после паузы
    expect(detector.feed(0.02, 3400)).toBe("stop");
  });
});
