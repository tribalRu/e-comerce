import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Оркестратор перевода — `src/lib/translate/index.ts`.
 *
 * Проверяются решения оркестратора: режим stub, обход цепочки провайдеров,
 * разбор ответа модели, кэш в БД importer (повторный перевод не тратит
 * вызовы) и отказ, когда не сработал ни один провайдер.
 *
 * Зависимости (БД, сайт-API, цепочка провайдеров, окружение) заменены
 * моками — внешних вызовов в тестах нет.
 */

const mocks = vi.hoisted(() => ({
  env: {
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    SCRAPER_MODE: "real" as "stub" | "real",
    TRANSLATE_PROVIDER_CHAIN: "zai,openai-compat",
    TRANSLATE_BASE_URL: "",
    TRANSLATE_API_KEY: "",
    TRANSLATE_MODEL: "",
    TRANSLATE_TIMEOUT_MS: 1_000,
    TRANSLATE_TOTAL_TIMEOUT_MS: 150_000,
    INTERNAL_API_SECRET: "test-internal-secret-0123456789abcdef",
    SITE_INTERNAL_URL: "http://127.0.0.1:3000",
  },
  translationChain: vi.fn(),
  findUnique: vi.fn(),
  upsert: vi.fn(),
  findManySpecAlias: vi.fn(),
  getSpecOptions: vi.fn(),
  realGetSpecOptions: null as null | typeof import("../../src/lib/siteApi")["getSpecOptions"],
}));

vi.mock("../../src/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/env")>();
  return { ...actual, env: mocks.env };
});

vi.mock("../../src/lib/translate/providers", () => ({
  translationChain: mocks.translationChain,
}));

vi.mock("../../src/lib/db", () => ({
  db: {
    translation: { findUnique: mocks.findUnique, upsert: mocks.upsert },
    specAlias: { findMany: mocks.findManySpecAlias },
  },
}));

vi.mock("../../src/lib/siteApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/siteApi")>();
  mocks.realGetSpecOptions = actual.getSpecOptions;
  return { ...actual, getSpecOptions: mocks.getSpecOptions };
});

import { translateProduct } from "../../src/lib/translate";
import { ProviderNotConfiguredError, ScraperError } from "../../src/lib/scrapers/base";
import type { SpecOptionRow } from "../../src/lib/siteApi";
import { MockServer } from "../helpers/mock-server";

const INPUT = {
  name: "Barbie Dreamtop Doll",
  description: "Doll for fun play",
  brand: "Barbie",
};

/** Провайдер, отвечающий заданным текстом. */
function providerReturning(name: string, response: string) {
  return {
    name,
    isConfigured: () => true,
    complete: vi.fn(async (_system: string, _user: string) => response),
  };
}

/** Провайдер, который падает с заданной ошибкой. */
function providerFailing(name: string, error: Error) {
  return {
    name,
    isConfigured: () => true,
    complete: vi.fn(async () => {
      throw error;
    }),
  };
}

/**
 * Провайдер, который тратит весь бюджет времени цепочки и падает:
 * часы сдвигаются за дедлайн, дальше цепочка идти не должна.
 */
function providerSpendingBudget(name: string, error: Error, spentMs: number) {
  return {
    name,
    isConfigured: () => true,
    complete: vi.fn(async () => {
      vi.setSystemTime(new Date(Date.now() + spentMs));
      throw error;
    }),
  };
}

/** Строка справочника характеристик. */
const row = (field: string, value: string): SpecOptionRow => ({
  id: 1,
  field,
  value,
  parentField: "",
  parentValue: "",
  sort: 0,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.SCRAPER_MODE = "real";
  mocks.env.TRANSLATE_PROVIDER_CHAIN = "zai,openai-compat";
  mocks.env.TRANSLATE_TOTAL_TIMEOUT_MS = 150_000;
  mocks.getSpecOptions.mockResolvedValue([]);
  mocks.translationChain.mockReturnValue([]);
  mocks.findUnique.mockResolvedValue(null);
  mocks.upsert.mockResolvedValue({});
  mocks.findManySpecAlias.mockResolvedValue([]);
});

describe("translateProduct", () => {
  it("в режиме stub перевод не выполняется", async () => {
    mocks.env.SCRAPER_MODE = "stub";

    const result = await translateProduct(INPUT);

    expect(result).toBeNull();
    expect(mocks.translationChain).not.toHaveBeenCalled();
  });

  it("без настроенных провайдеров возвращает null", async () => {
    const result = await translateProduct(INPUT);

    expect(result).toBeNull();
    expect(mocks.translationChain).toHaveBeenCalledTimes(1);
  });

  it("берёт следующий провайдер, если первый не ответил", async () => {
    const first = providerFailing("zai", new Error("z-ai не настроен"));
    const second = providerReturning(
      "openai-compat",
      JSON.stringify({
        nameRu: "Кукла ⟦1⟧ Dreamtop",
        descriptionRu: "Кукла для весёлых игр.",
        brandRu: null,
        specs: {},
      }),
    );
    mocks.translationChain.mockReturnValue([first, second]);

    const result = await translateProduct(INPUT);

    expect(first.complete).toHaveBeenCalledTimes(1);
    expect(second.complete).toHaveBeenCalledTimes(1);
    expect(result?.provider).toBe("openai-compat");
    // Плейсхолдер бренда восстановлен 1:1
    expect(result?.nameRu).toBe("Кукла Barbie Dreamtop");
    expect(result?.brandRu).toBe("Барби");
  });

  it("разбирает ответ модели с markdown-обёрткой", async () => {
    const provider = providerReturning(
      "openai-compat",
      "```json\n" +
        JSON.stringify({
          nameRu: "Кукла Barbie Dreamtop",
          descriptionRu: "Описание товара на русском.",
          specs: {},
        }) +
        "\n```",
    );
    mocks.translationChain.mockReturnValue([provider]);

    const result = await translateProduct(INPUT);

    expect(result?.nameRu).toBe("Кукла Barbie Dreamtop");
    expect(result?.descriptionRu).toBe("Описание товара на русском.");
  });

  it("повторный перевод берётся из кэша без вызова провайдера", async () => {
    const cache = new Map<string, { output: string }>();
    mocks.findUnique.mockImplementation(async ({ where }: { where: { hash: string } }) =>
      cache.get(where.hash) ?? null,
    );
    mocks.upsert.mockImplementation(
      async ({ where, create }: { where: { hash: string }; create: { output: string } }) => {
        cache.set(where.hash, { output: create.output });
        return {};
      },
    );

    const provider = providerReturning(
      "openai-compat",
      JSON.stringify({
        nameRu: "Кукла Barbie Dreamtop",
        descriptionRu: "Описание товара на русском.",
        specs: {},
      }),
    );
    mocks.translationChain.mockReturnValue([provider]);

    const first = await translateProduct(INPUT);
    const second = await translateProduct(INPUT);

    expect(provider.complete).toHaveBeenCalledTimes(1);
    expect(first?.nameRu).toBe("Кукла Barbie Dreamtop");
    expect(second?.nameRu).toBe("Кукла Barbie Dreamtop");
  });

  it("ошибка всех провайдеров не проходит молча", async () => {
    mocks.translationChain.mockReturnValue([
      providerFailing("zai", new Error("z-ai не настроен")),
      providerFailing("openai-compat", new Error("HTTP 500")),
    ]);

    await expect(translateProduct(INPUT)).rejects.toBeInstanceOf(ScraperError);
  });

  it("не настроенный провайдер — перевод пропускается, ошибки нет", async () => {
    mocks.translationChain.mockReturnValue([
      providerFailing("zai", new ProviderNotConfiguredError("z-ai не настроен")),
    ]);

    const result = await translateProduct(INPUT);

    expect(result).toBeNull();
  });

  it("реальная ошибка провайдера после не настроенного — ошибка не теряется", async () => {
    mocks.translationChain.mockReturnValue([
      providerFailing("zai", new ProviderNotConfiguredError("z-ai не настроен")),
      providerFailing("openai-compat", new Error("HTTP 500")),
    ]);

    await expect(translateProduct(INPUT)).rejects.toBeInstanceOf(ScraperError);
  });

  it("бюджет времени исчерпан — следующий провайдер не вызывается", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      mocks.env.TRANSLATE_TOTAL_TIMEOUT_MS = 1_000;

      // Первый провайдер съедает бюджет времени и падает; без проверки
      // дедлайна цепочка ушла бы ко второму провайдеру.
      const first = providerSpendingBudget("openai-compat", new Error("HTTP 429"), 2_000);
      const second = providerReturning(
        "openai-compat-local",
        JSON.stringify({
          nameRu: "Кукла Barbie Dreamtop",
          descriptionRu: "Описание товара на русском.",
          specs: {},
        }),
      );
      mocks.translationChain.mockReturnValue([first, second]);

      await expect(translateProduct(INPUT)).rejects.toThrow(/бюджет времени исчерпан/);
      expect(first.complete).toHaveBeenCalledTimes(1);
      expect(second.complete).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("в ответе модели характеристики дополняются словарными значениями", async () => {
    const provider = providerReturning(
      "openai-compat",
      JSON.stringify({
        nameRu: "Кукла Barbie Dreamtop",
        descriptionRu: "Кукла для весёлых игр.",
        specs: {},
      }),
    );
    mocks.translationChain.mockReturnValue([provider]);

    const result = await translateProduct(
      { ...INPUT, specs: { dollType: "Fashion Doll", material: "Plastic" } },
      { dictionary: [row("dollType", "Кукла моды"), row("material", "Пластик")] },
    );

    expect(result?.specs.dollType).toBe("Кукла моды");
    expect(result?.specs.material).toBe("Пластик");
    expect(result?.warnings).toEqual([]);
  });

  it("в промпт попадают допустимые значения справочника для непереведённого поля", async () => {
    const provider = providerReturning(
      "openai-compat",
      JSON.stringify({
        nameRu: "Кукла Barbie Dreamtop",
        descriptionRu: "Кукла для весёлых игр.",
        specs: {},
      }),
    );
    mocks.translationChain.mockReturnValue([provider]);

    await translateProduct(
      { ...INPUT, specs: { hairColor: "light brown" } },
      { dictionary: [row("hairColor", "Блонд"), row("hairColor", "Брюнет")] },
    );

    const [system, user] = provider.complete.mock.calls[0];
    expect(`${system}\n${user}`).toContain("Блонд");
    expect(`${system}\n${user}`).toContain("Брюнет");
  });

  it("числа и списки доезжают до карточки", async () => {
    const provider = providerReturning(
      "openai-compat",
      JSON.stringify({
        nameRu: "Кукла Barbie Dreamtop",
        descriptionRu: "Кукла для весёлых игр.",
        specs: {},
      }),
    );
    mocks.translationChain.mockReturnValue([provider]);

    const result = await translateProduct(
      { ...INPUT, specs: { releaseYear: 2023, ageGroups: ["Preschool"] } },
      { dictionary: [row("ageGroups", "Дошкольники")] },
    );

    expect(result?.specs.releaseYear).toBe(2023);
    expect(result?.specs.ageGroups).toEqual(["Дошкольники"]);
  });

  it("изменение справочника меняет ключ кэша — перевод повторяется", async () => {
    const cache = new Map<string, { output: string }>();
    mocks.findUnique.mockImplementation(async ({ where }: { where: { hash: string } }) =>
      cache.get(where.hash) ?? null,
    );
    mocks.upsert.mockImplementation(
      async ({ where, create }: { where: { hash: string }; create: { output: string } }) => {
        cache.set(where.hash, { output: create.output });
        return {};
      },
    );

    const provider = providerReturning(
      "openai-compat",
      JSON.stringify({
        nameRu: "Кукла Barbie Dreamtop",
        descriptionRu: "Описание товара на русском.",
        specs: {},
      }),
    );
    mocks.translationChain.mockReturnValue([provider]);

    await translateProduct(INPUT, { dictionary: [row("dollType", "Кукла моды")] });
    await translateProduct(INPUT, {
      dictionary: [row("dollType", "Кукла моды"), row("material", "Пластик")],
    });

    expect(provider.complete).toHaveBeenCalledTimes(2);
  });

  it("изменение ручного алиаса меняет ключ кэша — перевод повторяется", async () => {
    const cache = new Map<string, { output: string }>();
    mocks.findUnique.mockImplementation(async ({ where }: { where: { hash: string } }) =>
      cache.get(where.hash) ?? null,
    );
    mocks.upsert.mockImplementation(
      async ({ where, create }: { where: { hash: string }; create: { output: string } }) => {
        cache.set(where.hash, { output: create.output });
        return {};
      },
    );

    const provider = providerReturning(
      "openai-compat",
      JSON.stringify({
        nameRu: "Кукла Barbie Dreamtop",
        descriptionRu: "Кукла для весёлых игр.",
        specs: {},
      }),
    );
    mocks.translationChain.mockReturnValue([provider]);

    await translateProduct(INPUT, { dictionary: [row("dollType", "Кукла моды")] });
    mocks.findManySpecAlias.mockResolvedValue([
      { id: 1, field: "dollType", enValue: "Fashion Doll", ruValue: "Кукла моды" },
    ]);
    await translateProduct(INPUT, { dictionary: [row("dollType", "Кукла моды")] });

    expect(provider.complete).toHaveBeenCalledTimes(2);
  });

  it("битый справочник с сайта → перевод продолжается без маркеров", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/api/internal/catalog/spec-options", {
        status: 200,
        body: JSON.stringify({
          items: [
            {
              id: 1,
              field: "dollType",
              value: null,
              parentField: "",
              parentValue: "",
              sort: 0,
            },
          ],
        }),
        headers: { "content-type": "application/json" },
      });
      mocks.env.SITE_INTERNAL_URL = server.url;
      mocks.getSpecOptions.mockImplementation(mocks.realGetSpecOptions!);

      const provider = providerReturning(
        "openai-compat",
        JSON.stringify({
          nameRu: "Кукла Barbie Dreamtop",
          descriptionRu: "Кукла для весёлых игр.",
          specs: { articulation: "5 точек" },
        }),
      );
      mocks.translationChain.mockReturnValue([provider]);

      const result = await translateProduct(INPUT);

      expect(result).not.toBeNull();
      expect(result?.warnings).toEqual([]);
      expect(result?.specs.articulation).toBe("5 точек");
    } finally {
      mocks.getSpecOptions.mockResolvedValue([]);
      mocks.env.SITE_INTERNAL_URL = "http://127.0.0.1:3000";
      await server.close();
    }
  });

  it("ошибка чтения ручных алиасов не ломает перевод", async () => {
    mocks.findManySpecAlias.mockRejectedValue(new Error("БД недоступна"));

    const provider = providerReturning(
      "openai-compat",
      JSON.stringify({
        nameRu: "Кукла Barbie Dreamtop",
        descriptionRu: "Кукла для весёлых игр.",
        specs: {},
      }),
    );
    mocks.translationChain.mockReturnValue([provider]);

    const result = await translateProduct(INPUT);

    expect(mocks.findManySpecAlias).toHaveBeenCalled();
    expect(result?.provider).toBe("openai-compat");
  });

  it("алиасы читаются по возрастанию id — побеждает более новый", async () => {
    const provider = providerReturning(
      "openai-compat",
      JSON.stringify({
        nameRu: "Кукла Barbie Dreamtop",
        descriptionRu: "Кукла для весёлых игр.",
        specs: {},
      }),
    );
    mocks.translationChain.mockReturnValue([provider]);
    // Два алиаса отличаются только регистром EN-значения: порядок чтения
    // решает, какой из них победит.
    mocks.findManySpecAlias.mockResolvedValue([
      { id: 1, field: "dollType", enValue: "Fashion Doll", ruValue: "Кукла моды" },
      { id: 2, field: "dollType", enValue: "fashion doll", ruValue: "Кукла-малыш" },
    ]);

    const result = await translateProduct(
      { ...INPUT, specs: { dollType: "Fashion Doll" } },
      {
        dictionary: [
          row("dollType", "Кукла моды"),
          { ...row("dollType", "Кукла-малыш"), id: 2 },
        ],
      },
    );

    expect(mocks.findManySpecAlias).toHaveBeenCalledWith({ orderBy: { id: "asc" } });
    expect(result?.specs.dollType).toBe("Кукла-малыш");
  });
});
