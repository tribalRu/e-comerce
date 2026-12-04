import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Провайдеры перевода — `src/lib/translate/providers.ts`.
 *
 * Проверяются: порядок цепочки по TRANSLATE_PROVIDER_CHAIN, готовность
 * openai-compat (нужен TRANSLATE_BASE_URL), формат запроса к
 * OpenAI-совместимому эндпоинту и понятная ошибка, когда z-ai не настроен
 * (нет SDK или нет .z-ai-config), перебор моделей одного эндпоинта,
 * локальный провайдер и бюджет времени на всю цепочку.
 */

const mocks = vi.hoisted(() => ({
  env: {
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    TRANSLATE_PROVIDER_CHAIN: "zai,openai-compat",
    TRANSLATE_BASE_URL: "",
    TRANSLATE_API_KEY: "",
    TRANSLATE_MODEL: "",
    TRANSLATE_TIMEOUT_MS: 5_000,
    TRANSLATE_LOCAL_BASE_URL: "",
    TRANSLATE_LOCAL_API_KEY: "",
    TRANSLATE_LOCAL_MODEL: "",
    TRANSLATE_LOCAL_TIMEOUT_MS: undefined as number | undefined,
    TRANSLATE_TOTAL_TIMEOUT_MS: 150_000,
    TRANSLATE_NVIDIA_BASE_URL: "",
    TRANSLATE_NVIDIA_API_KEY: "",
    TRANSLATE_NVIDIA_MODEL: "",
  },
}));

vi.mock("../../src/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/env")>();
  return { ...actual, env: mocks.env };
});

// SDK z-ai не установлен: импорт падает — провайдер обязан сообщить об этом
// понятной ошибкой, а не сырым «Cannot find package».
vi.mock("z-ai-web-dev-sdk", () => {
  throw new Error("Cannot find package 'z-ai-web-dev-sdk'");
});

import { translationChain, type TranslationProvider } from "../../src/lib/translate/providers";
import { ProviderNotConfiguredError, ScraperError } from "../../src/lib/scrapers/base";
import { MockServer } from "../helpers/mock-server";

beforeEach(() => {
  mocks.env.TRANSLATE_PROVIDER_CHAIN = "zai,openai-compat";
  mocks.env.TRANSLATE_BASE_URL = "";
  mocks.env.TRANSLATE_API_KEY = "";
  mocks.env.TRANSLATE_MODEL = "";
  mocks.env.TRANSLATE_LOCAL_BASE_URL = "";
  mocks.env.TRANSLATE_LOCAL_API_KEY = "";
  mocks.env.TRANSLATE_LOCAL_MODEL = "";
  mocks.env.TRANSLATE_LOCAL_TIMEOUT_MS = undefined;
  mocks.env.TRANSLATE_TIMEOUT_MS = 5_000;
  mocks.env.TRANSLATE_NVIDIA_BASE_URL = "";
  mocks.env.TRANSLATE_NVIDIA_API_KEY = "";
  mocks.env.TRANSLATE_NVIDIA_MODEL = "";
});

/** Провайдер цепочки по имени; падает, если звено не найдено. */
function providerByName(name: string): TranslationProvider {
  const provider = translationChain().find((item) => item.name === name);
  if (!provider) throw new Error(`провайдер ${name} не найден в цепочке`);
  return provider;
}

/** Ответ mock-сервера с содержимым модели. */
function modelResponse(content: string) {
  return {
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ choices: [{ message: { content } }] }),
  };
}

describe("translationChain", () => {
  it("следует порядку TRANSLATE_PROVIDER_CHAIN", () => {
    mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat,zai";

    expect(translationChain().map((provider) => provider.name)).toEqual([
      "openai-compat",
      "zai",
    ]);
  });

  it("пропускает неизвестные имена провайдеров", () => {
    mocks.env.TRANSLATE_PROVIDER_CHAIN = "unknown,zai";

    expect(translationChain().map((provider) => provider.name)).toEqual(["zai"]);
  });

  it("openai-compat без TRANSLATE_BASE_URL не считается настроенным", () => {
    const provider = translationChain().find((item) => item.name === "openai-compat");

    expect(provider?.isConfigured()).toBe(false);
  });
});

describe("openai-compat", () => {
  it("отправляет запрос в /chat/completions и возвращает ответ модели", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/chat/completions", {
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          choices: [{ message: { content: "{\"nameRu\":\"Кукла\"}" } }],
        }),
      });
      mocks.env.TRANSLATE_BASE_URL = server.url;
      mocks.env.TRANSLATE_MODEL = "test-model";

      const provider = translationChain().find((item) => item.name === "openai-compat");
      const answer = await provider?.complete("system", "user");

      expect(answer).toBe("{\"nameRu\":\"Кукла\"}");
      expect(server.requests).toHaveLength(1);
      expect(server.requests[0]?.path).toBe("/chat/completions");
      expect(server.requests[0]?.method).toBe("POST");
    } finally {
      await server.close();
    }
  });

  it("облачный провайдер уважает TRANSLATE_TIMEOUT_MS", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/chat/completions", {
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ choices: [{ message: { content: "{\"nameRu\":\"Кукла\"}" } }] }),
        delayMs: 1_000,
      });
      mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat";
      mocks.env.TRANSLATE_BASE_URL = server.url;
      mocks.env.TRANSLATE_MODEL = "model-a";
      mocks.env.TRANSLATE_TIMEOUT_MS = 200;

      const error = await providerByName("openai-compat")
        .complete("system", "user")
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ScraperError);
      expect((error as Error).message).toContain("таймаут");
    } finally {
      await server.close();
    }
  });

  it("ошибка HTTP превращается в ScraperError", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/chat/completions", { status: 500, body: "boom" });
      mocks.env.TRANSLATE_BASE_URL = server.url;

      const provider = translationChain().find((item) => item.name === "openai-compat");

      await expect(provider?.complete("system", "user")).rejects.toBeInstanceOf(ScraperError);
    } finally {
      await server.close();
    }
  });
});

describe("zai", () => {
  it("без установленного SDK сообщает ProviderNotConfiguredError", async () => {
    const provider = translationChain().find((item) => item.name === "zai");

    await expect(provider?.complete("system", "user")).rejects.toBeInstanceOf(
      ProviderNotConfiguredError,
    );
  });

  it("исчерпанный бюджет → ScraperError до обращения к SDK", async () => {
    const error = await providerByName("zai")
      .complete("system", "user", { deadline: Date.now() - 1 })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ScraperError);
    expect(error).not.toBeInstanceOf(ProviderNotConfiguredError);
    expect((error as Error).message).toContain("бюджет");
  });

  it("зависший запрос SDK → таймаут попытки", async () => {
    vi.doMock("z-ai-web-dev-sdk", () => ({
      default: {
        create: async () => ({
          chat: { completions: { create: () => new Promise(() => {}) } },
        }),
      },
    }));

    const error = await providerByName("zai")
      .complete("system", "user", { deadline: Date.now() + 50 })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ScraperError);
    expect(error).not.toBeInstanceOf(ProviderNotConfiguredError);
    expect((error as Error).message).toContain("таймаут");

    // Возвращаем мок «SDK не установлен» для следующих тестов файла.
    vi.doMock("z-ai-web-dev-sdk", () => {
      throw new Error("Cannot find package 'z-ai-web-dev-sdk'");
    });
  });
});

describe("openai-compat: список моделей", () => {
  it("429 на первой модели → используется вторая модель", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/chat/completions", [
        { status: 429, body: "rate limited" },
        modelResponse("{\"nameRu\":\"Кукла\"}"),
      ]);
      mocks.env.TRANSLATE_BASE_URL = server.url;
      mocks.env.TRANSLATE_MODEL = "model-a,model-b";

      const answer = await providerByName("openai-compat").complete("system", "user");

      expect(answer).toBe("{\"nameRu\":\"Кукла\"}");
      expect(server.requests).toHaveLength(2);
      expect(server.requests[1]?.body).toContain('"model":"model-b"');
    } finally {
      await server.close();
    }
  });

  it("все модели исчерпаны → ScraperError с именами моделей", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/chat/completions", { status: 500, body: "boom" });
      mocks.env.TRANSLATE_BASE_URL = server.url;
      mocks.env.TRANSLATE_MODEL = "model-a,model-b";

      const error = await providerByName("openai-compat")
        .complete("system", "user")
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ScraperError);
      expect((error as Error).message).toContain("model-a");
      expect((error as Error).message).toContain("model-b");
      expect(server.requests).toHaveLength(2);
    } finally {
      await server.close();
    }
  });

  it("одна модель работает как раньше", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/chat/completions", modelResponse("{\"nameRu\":\"Кукла\"}"));
      mocks.env.TRANSLATE_BASE_URL = server.url;
      mocks.env.TRANSLATE_MODEL = "test-model";

      const answer = await providerByName("openai-compat").complete("system", "user");

      expect(answer).toBe("{\"nameRu\":\"Кукла\"}");
      expect(server.requests).toHaveLength(1);
      expect(server.requests[0]?.body).toContain('"model":"test-model"');
    } finally {
      await server.close();
    }
  });
});

describe("openai-compat-local", () => {
  it("без TRANSLATE_LOCAL_BASE_URL не считается настроенным", () => {
    mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat,openai-compat-local";

    expect(providerByName("openai-compat-local").isConfigured()).toBe(false);
  });

  it("недоступный локальный сервер → ProviderNotConfiguredError", async () => {
    mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat,openai-compat-local";
    mocks.env.TRANSLATE_LOCAL_BASE_URL = "http://127.0.0.1:41998";
    mocks.env.TRANSLATE_LOCAL_MODEL = "qwen2.5:7b";

    await expect(
      providerByName("openai-compat-local").complete("system", "user"),
    ).rejects.toBeInstanceOf(ProviderNotConfiguredError);
  });

  it("лимит попытки локального провайдера — TRANSLATE_LOCAL_TIMEOUT_MS", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/chat/completions", {
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ choices: [{ message: { content: "{\"nameRu\":\"Кукла\"}" } }] }),
        delayMs: 1_000,
      });
      mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat-local";
      mocks.env.TRANSLATE_LOCAL_BASE_URL = server.url;
      mocks.env.TRANSLATE_LOCAL_MODEL = "qwen2.5:14b";
      mocks.env.TRANSLATE_LOCAL_TIMEOUT_MS = 200;

      const error = await providerByName("openai-compat-local")
        .complete("system", "user")
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ScraperError);
      expect((error as Error).message).toContain("таймаут");
    } finally {
      await server.close();
    }
  });

  it("локальный запрос идёт через собственный Agent без потолка заголовков", async () => {
    const server = await MockServer.start();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      server.respond("/chat/completions", modelResponse("{\"nameRu\":\"Кукла\"}"));
      mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat-local";
      mocks.env.TRANSLATE_LOCAL_BASE_URL = server.url;
      mocks.env.TRANSLATE_LOCAL_MODEL = "qwen2.5:14b";

      await providerByName("openai-compat-local").complete("system", "user");

      const init = fetchSpy.mock.calls[0]?.[1] as { dispatcher?: unknown } | undefined;
      expect(init?.dispatcher).toBeDefined();
    } finally {
      fetchSpy.mockRestore();
      await server.close();
    }
  });

  it("облачный запрос остаётся без собственного dispatcher", async () => {
    const server = await MockServer.start();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      server.respond("/chat/completions", modelResponse("{\"nameRu\":\"Кукла\"}"));
      mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat";
      mocks.env.TRANSLATE_BASE_URL = server.url;
      mocks.env.TRANSLATE_MODEL = "test-model";

      await providerByName("openai-compat").complete("system", "user");

      const init = fetchSpy.mock.calls[0]?.[1] as { dispatcher?: unknown } | undefined;
      expect(init?.dispatcher).toBeUndefined();
    } finally {
      fetchSpy.mockRestore();
      await server.close();
    }
  });

  it("две локальные модели: ошибка первой → ответ второй", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/chat/completions", [
        { status: 500, body: "boom" },
        modelResponse("{\"nameRu\":\"Кукла\"}"),
      ]);
      mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat-local";
      mocks.env.TRANSLATE_LOCAL_BASE_URL = server.url;
      mocks.env.TRANSLATE_LOCAL_MODEL = "m1,m2";

      const answer = await providerByName("openai-compat-local").complete("system", "user");

      expect(answer).toBe("{\"nameRu\":\"Кукла\"}");
      expect(server.requests).toHaveLength(2);
      expect(server.requests[0]?.body).toContain('"model":"m1"');
      expect(server.requests[1]?.body).toContain('"model":"m2"');
    } finally {
      await server.close();
    }
  });

  it("ответ 500 → ScraperError (настоящая ошибка)", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/chat/completions", { status: 500, body: "boom" });
      mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat,openai-compat-local";
      mocks.env.TRANSLATE_LOCAL_BASE_URL = server.url;
      mocks.env.TRANSLATE_LOCAL_MODEL = "qwen2.5:7b";

      const error = await providerByName("openai-compat-local")
        .complete("system", "user")
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ScraperError);
      expect(error).not.toBeInstanceOf(ProviderNotConfiguredError);
    } finally {
      await server.close();
    }
  });
});

describe("цепочка провайдеров", () => {
  it("openai-compat → openai-compat-local", () => {
    mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat,openai-compat-local";

    expect(translationChain().map((provider) => provider.name)).toEqual([
      "openai-compat",
      "openai-compat-local",
    ]);
  });
});

describe("openai-compat-nvidia", () => {
  it("входит в цепочку по имени с сохранением порядка", () => {
    mocks.env.TRANSLATE_PROVIDER_CHAIN =
      "openai-compat,openai-compat-nvidia,openai-compat-local";

    expect(translationChain().map((provider) => provider.name)).toEqual([
      "openai-compat",
      "openai-compat-nvidia",
      "openai-compat-local",
    ]);
  });

  it("без TRANSLATE_NVIDIA_API_KEY не считается настроенным", () => {
    mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat-nvidia";

    expect(providerByName("openai-compat-nvidia").isConfigured()).toBe(false);
  });

  it("запрос идёт на дефолтный хост NIM с ключом из env", async () => {
    mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat-nvidia";
    mocks.env.TRANSLATE_NVIDIA_API_KEY = "nvapi-test-key";
    mocks.env.TRANSLATE_NVIDIA_MODEL = "meta/llama-3.3-70b-instruct";

    // fetch замокан: проверяем адрес и заголовки, сеть не дёргается.
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "{\"nameRu\":\"Кукла\"}" } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    try {
      const answer = await providerByName("openai-compat-nvidia").complete("system", "user");

      expect(answer).toBe("{\"nameRu\":\"Кукла\"}");
      const url = String(fetchSpy.mock.calls[0]?.[0]);
      expect(url).toBe("https://integrate.api.nvidia.com/v1/chat/completions");
      const init = fetchSpy.mock.calls[0]?.[1] as { headers?: Record<string, string> };
      expect(init.headers?.authorization).toBe("Bearer nvapi-test-key");
      expect(init.headers?.["content-type"]).toBe("application/json");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("TRANSLATE_NVIDIA_BASE_URL переопределяет хост", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/chat/completions", modelResponse("{\"nameRu\":\"Кукла\"}"));
      mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat-nvidia";
      mocks.env.TRANSLATE_NVIDIA_BASE_URL = server.url;
      mocks.env.TRANSLATE_NVIDIA_API_KEY = "nvapi-test-key";
      mocks.env.TRANSLATE_NVIDIA_MODEL = "test-model";

      const answer = await providerByName("openai-compat-nvidia").complete("system", "user");

      expect(answer).toBe("{\"nameRu\":\"Кукла\"}");
      expect(server.requests).toHaveLength(1);
      expect(server.requests[0]?.path).toBe("/chat/completions");
    } finally {
      await server.close();
    }
  });
});

describe("бюджет времени", () => {
  it("исчерпанный бюджет → запрос не отправляется", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/chat/completions", modelResponse("{\"nameRu\":\"Кукла\"}"));
      mocks.env.TRANSLATE_BASE_URL = server.url;
      mocks.env.TRANSLATE_MODEL = "model-a";

      const error = await providerByName("openai-compat")
        .complete("system", "user", { deadline: Date.now() - 1 })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ScraperError);
      expect((error as Error).message).toContain("бюджет");
      expect(server.requests).toHaveLength(0);
    } finally {
      await server.close();
    }
  });
});
