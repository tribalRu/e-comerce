import {
  InvalidScrapedDataError,
  ProviderAuthError,
  ProviderQuotaError,
  RateLimitError,
  ScraperError,
} from "./base";

/**
 * Общий HTTP-вызов для провайдеров скрапинга.
 *
 * Ограничения заданы требованиями этапа 5a:
 *   - таймаут 30 с;
 *   - не более 5 МБ тела ответа.
 *
 * Статусы переводятся в классы ошибок скраперов, чтобы воркер решал,
 * повторять попытку или сразу помечать элемент failed:
 *   401/403 → ProviderAuthError, 402 → ProviderQuotaError,
 *   429 → RateLimitError, 5xx/таймаут/сеть → ScraperError,
 *   прочие 4xx → InvalidScrapedDataError.
 */

export const HTTP_TIMEOUT_MS = 30_000;
export const HTTP_MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

export interface HttpRequestOptions {
  /** Имя провайдера для сообщений об ошибках: "Firecrawl". */
  provider: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /**
   * Политика редиректов: "follow" (по умолчанию) или "manual" — 3xx
   * возвращаются вызывающему как обычный ответ, решать ему.
   */
  redirect?: RequestRedirect;
  /**
   * Дополнительная проверка ответа до стандартной классификации статуса.
   * Используется провайдерами с двумя уровнями статуса (Crawlbase: HTTP-статус
   * API и cb_status самого обхода) — хук может бросить свой класс ошибки.
   */
  inspectResponse?: (status: number, headers: Headers) => void;
}

export interface HttpResponse {
  status: number;
  headers: Headers;
  body: string;
}

export async function httpRequest(
  url: string,
  options: HttpRequestOptions,
): Promise<HttpResponse> {
  const {
    provider,
    method = "GET",
    headers = {},
    body,
    timeoutMs = HTTP_TIMEOUT_MS,
    maxBytes = HTTP_MAX_RESPONSE_BYTES,
    redirect = "follow",
  } = options;

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body,
      redirect,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw networkError(error, provider, timeoutMs);
  }

  const text = await readBody(response, provider, maxBytes);
  options.inspectResponse?.(response.status, response.headers);
  // 3xx при redirect="manual" — не ошибка: вызывающий сам решает, куда идти.
  const isRedirect = response.status >= 300 && response.status < 400;
  if (!isRedirect || redirect !== "manual") {
    assertSuccessStatus(response.status, provider);
  }

  return { status: response.status, headers: response.headers, body: text };
}

/** Читает тело потоком и обрывает чтение при превышении лимита. */
async function readBody(
  response: Response,
  provider: string,
  maxBytes: number,
): Promise<string> {
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new InvalidScrapedDataError(
          `${provider}: ответ больше ${formatMegabytes(maxBytes)}`,
        );
      }

      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof InvalidScrapedDataError) throw error;

    throw new ScraperError(
      `${provider}: не удалось прочитать ответ (${describeError(error)})`,
      { cause: error },
    );
  }

  return new TextDecoder().decode(concat(chunks, total));
}

function assertSuccessStatus(status: number, provider: string): void {
  if (status >= 200 && status < 300) return;

  if (status === 429) {
    throw new RateLimitError(`${provider}: превышен лимит запросов (HTTP 429)`);
  }

  if (status === 401 || status === 403) {
    throw new ProviderAuthError(`${provider}: ключ отклонён (HTTP ${status})`);
  }

  if (status === 402) {
    throw new ProviderQuotaError(`${provider}: исчерпан лимит кредитов (HTTP 402)`);
  }

  if (status >= 500) {
    throw new ScraperError(`${provider}: временная ошибка сервиса (HTTP ${status})`);
  }

  if (status === 400 || status === 404) {
    throw new InvalidScrapedDataError(`${provider}: запрос отклонён (HTTP ${status})`);
  }

  throw new InvalidScrapedDataError(`${provider}: неожиданный ответ (HTTP ${status})`);
}

function networkError(
  error: unknown,
  provider: string,
  timeoutMs: number,
): ScraperError {
  if (isTimeoutError(error)) {
    return new ScraperError(
      `${provider}: таймаут ${formatTimeout(timeoutMs)}`,
      { cause: error },
    );
  }

  return new ScraperError(
    `${provider}: сетевая ошибка (${describeError(error)})`,
    { cause: error },
  );
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "TimeoutError" ||
    error.name === "AbortError" ||
    /timed? ?out/i.test(error.message)
  );
}

/** Текст ошибки без стека; ключи провайдера в сообщениях не участвуют. */
function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const normalized = message.replace(/\s+/g, " ").trim();

  return normalized.length > 200 ? `${normalized.slice(0, 199)}…` : normalized;
}

function formatMegabytes(bytes: number): string {
  const megabytes = bytes / (1024 * 1024);
  return `${Number.isInteger(megabytes) ? megabytes : megabytes.toFixed(1)} МБ`;
}

function formatTimeout(timeoutMs: number): string {
  return timeoutMs >= 1000
    ? `${Math.round(timeoutMs / 1000)} с`
    : `${timeoutMs} мс`;
}

function concat(chunks: Uint8Array[], total: number): Uint8Array {
  const result = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return result;
}
