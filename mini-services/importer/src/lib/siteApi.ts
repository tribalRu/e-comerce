import { createHash, createHmac } from "node:crypto";
import { z } from "zod";
import { env } from "./env";
import { logger } from "./logger";

/**
 * Клиент внутреннего API сайта.
 *
 * Каталог принадлежит сайту, поэтому importer не пишет в Product/ProductImage
 * напрямую. Каждый запрос подписывается HMAC-SHA256; секрет и подпись не
 * попадают в логи. По умолчанию — до 3 попыток только для 5xx и сетевых ошибок.
 *
 * Формула подписи — общая для обоих направлений (сайт ↔ importer):
 *
 *   payload   = `${timestamp}.${METHOD}.${pathname}${search}.${sha256hex(body)}`
 *   signature = HMAC-SHA256(INTERNAL_API_SECRET, payload)
 *
 * Проверяет подпись сайт: src/lib/internal-auth.ts.
 */

const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_ATTEMPTS = 3;
const MIN_SECRET_LENGTH = 32;

export interface SiteApiRequestOptions {
  timeoutMs?: number;
  /** Всего попыток, включая первую. */
  maxAttempts?: number;
}

export interface DraftInput {
  sourceUrl: string;
  sourceSite: string;
  name: string;
  brand?: string;
  description?: string;
  originalPrice?: number;
  originalCurrency?: string;
  /** Сырые характеристики источника (значения EN); структуру приводит сайт */
  specs?: Record<string, unknown>;
  /** Коды площадок: ASIN/TCIN/DPCI/walmartId/артикул Mattel/UPC */
  sourceCodes?: Record<string, unknown>;
  /** EN-оригиналы для учёта: линейка и персонаж из источника */
  lineOriginal?: string;
  characterOriginal?: string;
}

export interface RegisterImageInput {
  url: string;
  sha256: string;
  sourceUrl?: string;
  sortOrder: number;
  isMain: boolean;
}

export interface ScrapeDataInput {
  name?: string;
  brand?: string;
  description?: string;
  /** Применяется только если текущее описание товара пустое. */
  descriptionIfEmpty?: string;
  originalPrice?: number;
  originalCurrency?: string;
  lastScrapedAt?: string;
  /** Момент автоматического перевода (этап 9). */
  translatedAt?: string;
  /** RU-характеристики (после перевода) или EN-сырьё — структуру приводит сайт */
  specs?: Record<string, unknown>;
  /** Коды площадок: ASIN/TCIN/DPCI/walmartId/артикул Mattel/UPC */
  sourceCodes?: Record<string, unknown>;
}

export class SiteApiError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly retryable: boolean;

  constructor(
    message: string,
    options: {
      code: string;
      status?: number;
      retryable?: boolean;
      cause?: unknown;
    },
  ) {
    super(message, { cause: options.cause });
    this.name = "SiteApiError";
    this.code = options.code;
    this.status = options.status;
    this.retryable = options.retryable ?? false;
  }
}

export async function lookup(
  urls: string[],
  options?: SiteApiRequestOptions,
): Promise<Record<string, number>> {
  const response = await request<{ found: Record<string, number> }>(
    "POST",
    "/api/internal/catalog/lookup",
    { urls },
    options,
  );
  return response.found;
}

/** Строка справочника характеристик (GET /api/internal/catalog/spec-options). */
export interface SpecOptionRow {
  id: number;
  field: string;
  value: string;
  parentField: string;
  parentValue: string;
  sort: number;
}

/** Форма ответа сайта: строка справочника — как в prisma/schema.prisma. */
const specOptionSchema = z.object({
  id: z.number(),
  field: z.string(),
  value: z.string(),
  parentField: z.string(),
  parentValue: z.string(),
  sort: z.number(),
});

/** Конверт ответа справочника: разыменовывается items, его и проверяем. */
const specDictionarySchema = z.object({
  items: z.array(specOptionSchema),
});

/**
 * Словарь RU-значений характеристик (этап 9): используется при маппинге
 * EN-атрибутов источника. Только чтение; изменения — в админке сайта.
 *
 * Ответ сайта проверяется zod: битый справочник — SiteApiError
 * INVALID_RESPONSE, а не TypeError в вызывающем коде.
 */
export async function getSpecOptions(
  options?: SiteApiRequestOptions,
): Promise<SpecOptionRow[]> {
  const response = await request<unknown>(
    "GET",
    "/api/internal/catalog/spec-options",
    undefined,
    options,
  );

  const parsed = specDictionarySchema.safeParse(response);
  if (!parsed.success) {
    throw new SiteApiError("Сайт вернул некорректный справочник характеристик", {
      code: "INVALID_RESPONSE",
      cause: parsed.error,
    });
  }
  return parsed.data.items;
}

export async function createDraft(
  data: DraftInput,
  options?: SiteApiRequestOptions,
): Promise<{ productId: number; existed: boolean }> {
  return request("POST", "/api/internal/catalog/drafts", data, options);
}

export async function registerImages(
  productId: number,
  images: RegisterImageInput[],
  options?: SiteApiRequestOptions,
): Promise<{ productId: number; created: number; image: string }> {
  return request(
    "POST",
    `/api/internal/catalog/products/${productId}/images`,
    { images },
    options,
  );
}

export async function updateScrapeData(
  productId: number,
  data: ScrapeDataInput,
  options?: SiteApiRequestOptions,
): Promise<{ productId: number }> {
  return request(
    "PATCH",
    `/api/internal/catalog/products/${productId}/scrape-data`,
    data,
    options,
  );
}

async function request<T>(
  method: "GET" | "POST" | "PATCH",
  pathname: string,
  body: unknown,
  options: SiteApiRequestOptions = {},
): Promise<T> {
  const secret = env.INTERNAL_API_SECRET;
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new SiteApiError("Внутренний API сайта не настроен", {
      code: "NOT_CONFIGURED",
    });
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  // GET идёт без тела: подписываем пустую строку (так же, как сайт в
  // importer-client). JSON.stringify(undefined) вернул бы undefined, и
  // подпись невозможно было бы посчитать.
  const rawBody = body === undefined ? "" : JSON.stringify(body);
  const url = new URL(pathname, env.SITE_INTERNAL_URL);
  const requestPath = url.pathname;
  // Подпись покрывает и query-строку: её нельзя подменить после подписания.
  const signedPath = `${url.pathname}${url.search}`;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const bodyHash = createHash("sha256").update(rawBody).digest("hex");
    const payload = `${timestamp}.${method}.${signedPath}.${bodyHash}`;
    const signature = createHmac("sha256", secret).update(payload).digest("hex");

    let retryable: SiteApiError | null = null;

    try {
      const response = await fetch(url, {
        method,
        headers: {
          "content-type": "application/json",
          "x-internal-timestamp": timestamp,
          "x-internal-signature": signature,
        },
        // GET не принимает тело (fetch бросает TypeError).
        ...(method === "GET" ? {} : { body: rawBody }),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const details = await readError(response);
        const error = new SiteApiError(details.message, {
          code: details.code,
          status: response.status,
          retryable: response.status >= 500,
        });

        if (!error.retryable || attempt === maxAttempts - 1) throw error;
        retryable = error;
      } else {
        return await readSuccess<T>(response);
      }
    } catch (caught) {
      const error =
        caught instanceof SiteApiError
          ? caught
          : new SiteApiError("Сайт недоступен", {
              code: "NETWORK_ERROR",
              retryable: true,
              cause: caught,
            });

      if (!error.retryable || attempt === maxAttempts - 1) throw error;
      retryable = error;
    }

    if (retryable) {
      logger.warn(
        {
          method,
          path: requestPath,
          attempt: attempt + 1,
          maxAttempts,
          status: retryable.status,
          code: retryable.code,
        },
        "Внутренний API сайта: повтор запроса",
      );
      await sleep(250 * 2 ** attempt);
    }
  }

  throw new SiteApiError("Внутренний API сайта не ответил", {
    code: "NO_RESPONSE",
    retryable: true,
  });
}

async function readSuccess<T>(response: Response): Promise<T> {
  const text = await response.text();

  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new SiteApiError("Внутренний API сайта вернул некорректный ответ", {
      code: "INVALID_RESPONSE",
      cause: error,
    });
  }
}

async function readError(
  response: Response,
): Promise<{ code: string; message: string }> {
  try {
    const body = (await response.json()) as {
      error?: { code?: unknown; message?: unknown };
    };
    const code =
      typeof body.error?.code === "string" ? body.error.code : `HTTP_${response.status}`;
    const message =
      typeof body.error?.message === "string"
        ? body.error.message
        : `Внутренний API сайта ответил ${response.status}`;

    return { code, message };
  } catch {
    return {
      code: `HTTP_${response.status}`,
      message: `Внутренний API сайта ответил ${response.status}`,
    };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
