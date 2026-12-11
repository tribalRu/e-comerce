import { Agent } from "undici";
import { env } from "../env";
import { ProviderNotConfiguredError, ScraperError } from "../scrapers/base";

/**
 * Провайдеры перевода (этап 9).
 *
 * Цепочка задаётся TRANSLATE_PROVIDER_CHAIN (дефолт "zai,openai-compat"):
 *  - zai — z-ai-web-dev-sdk (конфиг .z-ai-config в корне/домашнем каталоге);
 *  - openai-compat — облачный или любой OpenAI-совместимый /chat/completions:
 *    TRANSLATE_BASE_URL (+опционально TRANSLATE_API_KEY и TRANSLATE_MODEL);
 *  - openai-compat-local — локальный Ollama/LM Studio:
 *    TRANSLATE_LOCAL_BASE_URL (+опционально TRANSLATE_LOCAL_API_KEY и
 *    TRANSLATE_LOCAL_MODEL).
 *
 * У openai-совместимых провайдеров модель — список через запятую: модели
 * перебираются по порядку, ошибка попытки (HTTP ≠ 2xx, сеть, таймаут, ответ
 * не разобран) переходит к следующей модели.
 *
 * Ни один провайдер не настроен — translateProduct() возвращает null,
 * элемент остаётся с EN-данными (мягкая стадия).
 */

/** Опции одного вызова провайдера. */
export interface CompleteOptions {
  /** Момент, когда бюджет времени цепочки истекает (мс epoch). */
  deadline?: number;
}

export interface TranslationProvider {
  readonly name: string;
  /** true — провайдер настроен и будет вызван */
  isConfigured(): boolean;
  /** Один completion; ответ — текст (ожидается JSON от шаблона). */
  complete(system: string, user: string, options?: CompleteOptions): Promise<string>;
}

export function translationChain(): TranslationProvider[] {
  const all: TranslationProvider[] = [
    zaiProvider(),
    openaiCompatProvider(),
    openaiCompatNvidiaProvider(),
    openaiCompatLocalProvider(),
  ];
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

/** Список моделей из строки через запятую; пустые значения отброшены. */
export function parseModels(value?: string): string[] {
  return (value ?? "")
    .split(",")
    .map((model) => model.trim())
    .filter((model) => model !== "");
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
    async complete(system, user, completeOptions) {
      // Бюджет цепочки проверяем до SDK: истёкший дедлайн — настоящая ошибка
      // (ScraperError), а не «провайдер не настроен».
      const timeoutMs = attemptTimeout(completeOptions?.deadline, env.TRANSLATE_TIMEOUT_MS);
      if (timeoutMs === null) {
        throw new ScraperError("zai: бюджет времени исчерпан");
      }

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

      const completion = await withTimeout(
        client.chat.completions.create({
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          thinking: { type: "disabled" },
        }),
        timeoutMs,
        `zai: таймаут ${timeoutMs} мс`,
      );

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

/** Настройки одного OpenAI-совместимого эндпоинта. */
interface CompatSettings {
  /** Базовый URL без завершающего слеша. */
  baseUrl: string;
  apiKey?: string;
  /** Модели по порядку; пусто — одна модель "default". */
  models: string[];
}

interface CompatProviderOptions {
  name: string;
  /** Имя переменной с базовым URL — для понятной ошибки «не настроен». */
  baseUrlEnv: string;
  /** Настройки читаются на каждый вызов — env может измениться. */
  read: () => CompatSettings;
  /** Локальный сервер не запущен — это «не настроен», а не поломка. */
  connectionRefusedIsNotConfigured?: boolean;
  /** Отдельный лимит попытки; не задан — общий TRANSLATE_TIMEOUT_MS. */
  attemptLimit?: () => number;
  /** Локальный эндпоинт: свой Agent снимает 300-секундный потолок заголовков. */
  useLocalDispatcher?: boolean;
}

function compatProvider(options: CompatProviderOptions): TranslationProvider {
  const { name } = options;

  /** Один запрос к /chat/completions; ошибка — ScraperError. */
  async function request(
    settings: CompatSettings,
    model: string,
    system: string,
    user: string,
    timeoutMs: number,
  ): Promise<string> {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (settings.apiKey) {
      headers.authorization = `Bearer ${settings.apiKey}`;
    }

    // Локальная модель на CPU отвечает минутами, а Node-fetch обрывает
    // ожидание заголовков через 300 с — свой Agent снимает этот потолок.
    const dispatcher = options.useLocalDispatcher
      ? new Agent({ headersTimeout: 0, bodyTimeout: 0 })
      : undefined;

    try {
      let response: Response;
      try {
        response = await fetch(`${settings.baseUrl}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model,
            temperature: 0,
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(timeoutMs),
          ...(dispatcher ? { dispatcher } : {}),
        } as RequestInit);
      } catch (error) {
        if (options.connectionRefusedIsNotConfigured && errorCode(error) === "ECONNREFUSED") {
          throw new ProviderNotConfiguredError(
            `${name}: локальный сервер недоступен (соединение отклонено)`,
          );
        }
        const timedOut = isTimeout(error);
        const reason = timedOut
          ? "таймаут запроса"
          : errorCode(error) ?? (error instanceof Error ? error.message : "ошибка");
        throw new ScraperError(`${name}: сетевая ошибка (${reason})`, { cause: error });
      }

      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new ScraperError(
          `${name}: HTTP ${response.status}${body ? `: ${body.slice(0, 200)}` : ""}`,
        );
      }

      const payload = (await response.json().catch(() => null)) as ChatResponse | null;
      const content = payload?.choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.trim() === "") {
        throw new ScraperError(`${name} вернул пустой ответ`);
      }
      return content;
    } finally {
      // В Bun у Agent может не быть close — не маскируем им результат запроса.
      try {
        await dispatcher?.close?.();
      } catch {
        // Закрытие соединения не влияет на ответ.
      }
    }
  }

  return {
    name,
    isConfigured() {
      return options.read().baseUrl !== "";
    },
    async complete(system, user, completeOptions) {
      const settings = options.read();
      if (settings.baseUrl === "") {
        throw new ProviderNotConfiguredError(
          `${name} не настроен: ${options.baseUrlEnv} пуст`,
        );
      }

      const models = settings.models.length > 0 ? settings.models : ["default"];
      const failures: string[] = [];
      for (const [modelIndex, model] of models.entries()) {
        // Остаток бюджета делим между оставшимися моделями: медленная модель
        // не должна съесть всё время цепочки до её таймаута.
        const remaining =
          completeOptions?.deadline !== undefined
            ? completeOptions.deadline - Date.now()
            : undefined;
        const modelsLeft = models.length - modelIndex;
        const share =
          remaining !== undefined
            ? Math.max(1, Math.ceil(remaining / modelsLeft))
            : undefined;
        const timeoutMs = attemptTimeout(
          completeOptions?.deadline,
          Math.min(
            options.attemptLimit?.() ?? env.TRANSLATE_TIMEOUT_MS,
            share ?? Number.POSITIVE_INFINITY,
          ),
        );
        if (timeoutMs === null) {
          throw new ScraperError(`${name}: бюджет времени исчерпан`);
        }

        try {
          return await request(settings, model, system, user, timeoutMs);
        } catch (error) {
          // Локальный сервер не запущен — мягкий пропуск цепочки.
          if (error instanceof ProviderNotConfiguredError) throw error;
          failures.push(`${model}: ${error instanceof Error ? error.message : "ошибка"}`);
        }
      }

      throw new ScraperError(`${name}: не сработала ни одна модель (${failures.join("; ")})`);
    },
  };
}

function openaiCompatProvider(): TranslationProvider {
  return compatProvider({
    name: "openai-compat",
    baseUrlEnv: "TRANSLATE_BASE_URL",
    read: () => ({
      baseUrl: (env.TRANSLATE_BASE_URL ?? "").trim().replace(/\/+$/, ""),
      apiKey: env.TRANSLATE_API_KEY,
      models: parseModels(env.TRANSLATE_MODEL),
    }),
  });
}

/**
 * NVIDIA NIM (build.nvidia.com) — запасной OpenAI-совместимый эндпоинт на
 * случай недоступности моделей основного провайдера. Хост фиксированный,
 * поэтому провайдер считается настроенным при наличии ключа; базовый URL
 * переопределяется TRANSLATE_NVIDIA_BASE_URL (например, для тестов).
 */
const NVIDIA_NIM_DEFAULT_BASE_URL = "https://integrate.api.nvidia.com/v1";

function openaiCompatNvidiaProvider(): TranslationProvider {
  return compatProvider({
    name: "openai-compat-nvidia",
    baseUrlEnv: "TRANSLATE_NVIDIA_BASE_URL",
    read: () => {
      const apiKey = env.TRANSLATE_NVIDIA_API_KEY?.trim() ?? "";
      const configured = env.TRANSLATE_NVIDIA_BASE_URL?.trim() ?? "";
      return {
        // Без ключа baseUrl пустой → провайдер «не настроен», цепочка
        // пропускает звено без лишнего запроса.
        baseUrl:
          apiKey === ""
            ? ""
            : (configured !== ""
                ? configured
                : NVIDIA_NIM_DEFAULT_BASE_URL
              ).replace(/\/+$/, ""),
        apiKey: apiKey === "" ? undefined : apiKey,
        models: parseModels(env.TRANSLATE_NVIDIA_MODEL),
      };
    },
  });
}

function openaiCompatLocalProvider(): TranslationProvider {
  return compatProvider({
    name: "openai-compat-local",
    baseUrlEnv: "TRANSLATE_LOCAL_BASE_URL",
    read: () => ({
      baseUrl: (env.TRANSLATE_LOCAL_BASE_URL ?? "").trim().replace(/\/+$/, ""),
      apiKey: env.TRANSLATE_LOCAL_API_KEY,
      models: parseModels(env.TRANSLATE_LOCAL_MODEL),
    }),
    connectionRefusedIsNotConfigured: true,
    attemptLimit: () => env.TRANSLATE_LOCAL_TIMEOUT_MS ?? env.TRANSLATE_TIMEOUT_MS,
    useLocalDispatcher: true,
  });
}

/**
 * Таймаут одной попытки: не больше TRANSLATE_TIMEOUT_MS и не больше остатка
 * бюджета цепочки. null — бюджет исчерпан, запрос отправлять нельзя.
 */
function attemptTimeout(deadline: number | undefined, limit: number): number | null {
  if (deadline === undefined) return limit;
  const remaining = deadline - Date.now();
  if (remaining <= 0) return null;
  return Math.max(1, Math.min(limit, Math.ceil(remaining)));
}

/**
 * Гонка промиса с таймером: по истечении — ScraperError.
 * shortcut: запрос SDK не отменяется по таймауту — висящее обещание остаётся
 * в фоне; отменять можно, когда SDK примет AbortSignal.
 */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ScraperError(message)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Таймаут по AbortSignal: DOMException TimeoutError (возможно, в cause). */
function isTimeout(error: unknown, depth = 0): boolean {
  if (depth > 3 || typeof error !== "object" || error === null) return false;
  const candidate = error as { name?: unknown; message?: unknown; cause?: unknown };
  if (candidate.name === "TimeoutError") return true;
  if (typeof candidate.message === "string" && /timeout|aborted/i.test(candidate.message)) {
    return true;
  }
  return isTimeout(candidate.cause, depth + 1);
}

/** Код сетевой ошибки (ECONNREFUSED, ENOTFOUND…): самой ошибки, cause или errors. */
function errorCode(error: unknown, depth = 0): string | null {
  if (depth > 5 || typeof error !== "object" || error === null) return null;
  const candidate = error as { code?: unknown; cause?: unknown; errors?: unknown };
  if (typeof candidate.code === "string") return candidate.code;
  if (Array.isArray(candidate.errors)) {
    for (const item of candidate.errors) {
      const code = errorCode(item, depth + 1);
      if (code) return code;
    }
  }
  return errorCode(candidate.cause, depth + 1);
}
