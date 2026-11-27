import { env } from "../env";
import { ProviderNotConfiguredError, ScraperError } from "../scrapers/base";

/**
 * Провайдеры перевода (этап 9).
 *
 * Цепочка задаётся TRANSLATE_PROVIDER_CHAIN (дефолт "zai,openai-compat"):
 *  - zai — z-ai-web-dev-sdk (конфиг .z-ai-config в корне/домашнем каталоге);
 *  - openai-compat — любой OpenAI-совместимый /chat/completions (Ollama,
 *    LM Studio, облачные провайдеры): TRANSLATE_BASE_URL (+опционально
 *    TRANSLATE_API_KEY и TRANSLATE_MODEL).
 *
 * Ни один провайдер не настроен — translateProduct() возвращает null,
 * элемент остаётся с EN-данными (мягкая стадия).
 */

export interface TranslationProvider {
  readonly name: string;
  /** true — провайдер настроен и будет вызван */
  isConfigured(): boolean;
  /** Один completion; ответ — текст (ожидается JSON от шаблона). */
  complete(system: string, user: string): Promise<string>;
}

export function translationChain(): TranslationProvider[] {
  const all: TranslationProvider[] = [zaiProvider(), openaiCompatProvider()];
  const chain = (env.TRANSLATE_PROVIDER_CHAIN ?? "zai,openai-compat")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");

  const byName = new Map(all.map((provider) => [provider.name, provider]));
  const ordered: TranslationProvider[] = [];
  for (const name of chain) {
    const provider = byName.get(name);
    if (provider && !ordered.includes(provider)) ordered.push(provider);
  }

  return ordered;
}

// --- z-ai -------------------------------------------------------------------

function zaiProvider(): TranslationProvider {
  return {
    name: "zai",
    isConfigured() {
      // Конфиг SDK проверяется в момент вызова: у нас нет к нему доступа
      // без импорта, поэтому считаем провайдер настроенным всегда —
      // ошибки конфигурации ловятся в complete() и уходят в следующий
      // провайдер цепочки.
      return true;
    },
    async complete(system, user) {
      // SDK может быть не установлен (или не лежать в node_modules) — это
      // тоже «провайдер не настроен», а не падение пайплайна импорта.
      let ZAI: { create(): Promise<unknown> };
      try {
        ZAI = (await import("z-ai-web-dev-sdk")).default;
      } catch (error) {
        throw new ProviderNotConfiguredError(
          `z-ai не настроен (нет SDK z-ai-web-dev-sdk): ${error instanceof Error ? error.message : "ошибка"}`,
        );
      }

      let client: { chat: { completions: { create(body: unknown): Promise<ChatResponse> } } };
      try {
        client = (await ZAI.create()) as unknown as typeof client;
      } catch (error) {
        throw new ProviderNotConfiguredError(
          `z-ai не настроен (нет .z-ai-config): ${error instanceof Error ? error.message : "ошибка"}`,
        );
      }

      const completion = await client.chat.completions.create({
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        thinking: { type: "disabled" },
      });

      const content = completion.choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.trim() === "") {
        throw new ScraperError("z-ai вернул пустой ответ");
      }
      return content;
    },
  };
}

// --- openai-compatible ------------------------------------------------------

interface ChatResponse {
  choices?: Array<{ message?: { content?: unknown } }>;
}

function openaiCompatProvider(): TranslationProvider {
  return {
    name: "openai-compat",
    isConfigured() {
      return typeof env.TRANSLATE_BASE_URL === "string" && env.TRANSLATE_BASE_URL.trim() !== "";
    },
    async complete(system, user) {
      const baseUrl = (env.TRANSLATE_BASE_URL ?? "").replace(/\/+$/, "");
      if (baseUrl === "") {
        throw new ProviderNotConfiguredError("openai-compat не настроен: TRANSLATE_BASE_URL пуст");
      }

      const headers: Record<string, string> = { "content-type": "application/json" };
      if (env.TRANSLATE_API_KEY) {
        headers.authorization = `Bearer ${env.TRANSLATE_API_KEY}`;
      }

      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: env.TRANSLATE_MODEL ?? "default",
          temperature: 0,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(env.TRANSLATE_TIMEOUT_MS),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new ScraperError(
          `openai-compat: HTTP ${response.status}${body ? `: ${body.slice(0, 200)}` : ""}`,
        );
      }

      const payload = (await response.json().catch(() => null)) as ChatResponse | null;
      const content = payload?.choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.trim() === "") {
        throw new ScraperError("openai-compat вернул пустой ответ");
      }
      return content;
    },
  };
}
