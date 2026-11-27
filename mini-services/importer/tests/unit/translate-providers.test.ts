import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Провайдеры перевода — `src/lib/translate/providers.ts`.
 *
 * Проверяются: порядок цепочки по TRANSLATE_PROVIDER_CHAIN, готовность
 * openai-compat (нужен TRANSLATE_BASE_URL), формат запроса к
 * OpenAI-совместимому эндпоинту и понятная ошибка, когда z-ai не настроен
 * (нет SDK или нет .z-ai-config).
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

import { translationChain } from "../../src/lib/translate/providers";
import { ProviderNotConfiguredError, ScraperError } from "../../src/lib/scrapers/base";
import { MockServer } from "../helpers/mock-server";

beforeEach(() => {
  mocks.env.TRANSLATE_PROVIDER_CHAIN = "zai,openai-compat";
  mocks.env.TRANSLATE_BASE_URL = "";
  mocks.env.TRANSLATE_API_KEY = "";
  mocks.env.TRANSLATE_MODEL = "";
});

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
});
