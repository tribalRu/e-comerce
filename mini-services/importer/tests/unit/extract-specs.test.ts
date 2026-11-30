import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Стадия LLM-извлечения характеристик из текста товара.
 *
 * Возвращает EN-пары «поле → значение»: их переводит существующая стадия
 * перевода. Ошибка стадии не должна проходить молча, но и не должна ломать
 * импорт — воркер ловит исключение сам.
 */

const mocks = vi.hoisted(() => ({
  env: {
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    SCRAPER_MODE: "real" as "stub" | "real",
    TRANSLATE_PROVIDER_CHAIN: "openai-compat",
    TRANSLATE_TOTAL_TIMEOUT_MS: 150_000,
  },
  translationChain: vi.fn(),
}));

vi.mock("../../src/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/env")>();
  return { ...actual, env: mocks.env };
});

vi.mock("../../src/lib/translate/providers", () => ({
  translationChain: mocks.translationChain,
}));

import { extractSpecs } from "../../src/lib/extract-specs";
import { buildExtractPrompts } from "../../src/lib/extract-specs/prompt";
import { ProviderNotConfiguredError, ScraperError } from "../../src/lib/scrapers/base";

/** Провайдер, отвечающий заданным текстом. */
function providerReturning(response: string) {
  return {
    name: "openai-compat",
    isConfigured: () => true,
    complete: vi.fn(async (_system: string, _user: string) => response),
  };
}

/** Провайдер, который падает с заданной ошибкой. */
function providerFailing(error: Error) {
  return {
    name: "openai-compat",
    isConfigured: () => true,
    complete: vi.fn(async () => {
      throw error;
    }),
  };
}

const INPUT = {
  name: "Barbie Dreamtop Doll",
  description: "Doll with wavy brown hair. Includes 1 doll and 2 outfits.",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.SCRAPER_MODE = "real";
  mocks.env.TRANSLATE_TOTAL_TIMEOUT_MS = 150_000;
  mocks.translationChain.mockReturnValue([]);
});

describe("extractSpecs", () => {
  it("валидный ответ модели превращается в характеристики", async () => {
    mocks.translationChain.mockReturnValue([
      providerReturning(
        JSON.stringify({
          specs: {
            character: "Dream Ella",
            theme: "Fashion",
            releaseYear: 2023,
            height: "30 cm",
          },
        }),
      ),
    ]);

    const result = await extractSpecs(INPUT);

    expect(result?.specs).toEqual({
      character: "Dream Ella",
      theme: ["Fashion"],
      releaseYear: 2023,
    });
    expect(result?.provider).toBe("openai-compat");
  });

  it("плоский JSON от модели принимается как характеристики", async () => {
    mocks.translationChain.mockReturnValue([
      providerReturning(JSON.stringify({ dollType: "dolls", material: "Vinyl" })),
    ]);

    const result = await extractSpecs(INPUT);

    expect(result?.specs).toEqual({ dollType: "dolls", material: "Vinyl" });
  });

  it("ответ с неверным типом specs → пустые характеристики, без исключения", async () => {
    mocks.translationChain.mockReturnValue([
      providerReturning(JSON.stringify({ specs: "oops" })),
    ]);

    const result = await extractSpecs(INPUT);

    expect(result?.specs).toEqual({});
    expect(result?.provider).toBe("openai-compat");
  });

  it("невалидный ответ — ошибка, а не молчание", async () => {
    mocks.translationChain.mockReturnValue([providerReturning("не JSON")]);

    await expect(extractSpecs(INPUT)).rejects.toBeInstanceOf(ScraperError);
  });

  it("без настроенных провайдеров — null", async () => {
    const result = await extractSpecs(INPUT);

    expect(result).toBeNull();
  });

  it("в режиме stub — null, провайдеры не вызываются", async () => {
    mocks.env.SCRAPER_MODE = "stub";
    const provider = providerReturning("{}");
    mocks.translationChain.mockReturnValue([provider]);

    const result = await extractSpecs(INPUT);

    expect(result).toBeNull();
    expect(provider.complete).not.toHaveBeenCalled();
  });

  it("пустое описание — null", async () => {
    const provider = providerReturning("{}");
    mocks.translationChain.mockReturnValue([provider]);

    const result = await extractSpecs({ ...INPUT, description: "   " });

    expect(result).toBeNull();
    expect(provider.complete).not.toHaveBeenCalled();
  });

  it("провайдер не настроен — мягкий пропуск (null)", async () => {
    mocks.translationChain.mockReturnValue([
      providerFailing(new ProviderNotConfiguredError("openai-compat не настроен")),
    ]);

    const result = await extractSpecs(INPUT);

    expect(result).toBeNull();
  });

  it("реальная ошибка провайдера — ScraperError", async () => {
    mocks.translationChain.mockReturnValue([providerFailing(new Error("HTTP 500"))]);

    await expect(extractSpecs(INPUT)).rejects.toBeInstanceOf(ScraperError);
  });

  it("следующий провайдер цепочки используется после ошибки", async () => {
    const first = providerFailing(new Error("HTTP 500"));
    const second = providerReturning(JSON.stringify({ specs: { material: "Vinyl" } }));
    mocks.translationChain.mockReturnValue([first, second]);

    const result = await extractSpecs(INPUT);

    expect(first.complete).toHaveBeenCalledTimes(1);
    expect(second.complete).toHaveBeenCalledTimes(1);
    expect(result?.specs).toEqual({ material: "Vinyl" });
  });

  it("исчерпанный бюджет времени останавливает стадию", async () => {
    const provider = providerReturning("{}");
    mocks.translationChain.mockReturnValue([provider]);

    await expect(
      extractSpecs(INPUT, { deadline: Date.now() - 1 }),
    ).rejects.toBeInstanceOf(ScraperError);
    expect(provider.complete).not.toHaveBeenCalled();
  });
});

describe("buildExtractPrompts", () => {
  it("перечисляет поля характеристик и просит не выдумывать", () => {
    const { system, user } = buildExtractPrompts({
      name: "Barbie Dreamtop Doll",
      description: "Doll with wavy brown hair.",
    });

    expect(system).toContain("character");
    expect(system).toContain("releaseYear");
    expect(system).toContain("Не выдумывай");
    expect(user).toContain("Barbie Dreamtop Doll");
    expect(user).toContain("wavy brown hair");
  });
});
