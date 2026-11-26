import { env } from "../env";
import {
  InvalidScrapedDataError,
  ProviderNotConfiguredError,
  RateLimitError,
  ScraperError,
} from "./base";
import { httpRequest } from "./http";

/**
 * Клиент Crawlbase (Crawling API).
 *
 * Контракт сверен с документацией провайдера:
 *   GET https://api.crawlbase.com/?token=<token>&url=<url-encoded>
 *   GET https://api.crawlbase.com/?token=<token>&url=<url-encoded>&scraper=<name>
 *
 * Ответ: тело — HTML страницы либо JSON встроенного экстрактора; метаданные —
 * в заголовках `cb_status` (вердикт Crawlbase), `original_status` (ответ
 * целевого сайта) и `url` (финальный URL после редиректов). Для JSON
 * экстрактора те же статусы дублируются в теле ответа
 * (`{ original_status, cb_status, body }`) — их тоже учитываем.
 *
 * Статусы (docs.crawlbase.com/docs/status-codes):
 *   HTTP 200 — обход выполнен, дальше смотрим cb_status;
 *   HTTP 400 — некорректный запрос; 401 — токен отклонён; 402 — исчерпан
 *   лимит; 403 — аккаунт заблокирован; 429 — rate limit;
 *   HTTP 500/503/504/520 — временная ошибка (520 — обход не удался, причина
 *   в cb_status).
 *
 * cb_status:
 *   200 — страница получена (original_status может быть 404/410 — товара нет);
 *   207 — сайт ответил пустым телом;
 *   704 — сайт ответил другой ошибкой (код в original_status);
 *   705 — сайт ответил 403; 706 — сайт ответил 429;
 *   503 — распознан блок/капча; 595 — не найден css_click_selector;
 *   599 — внутренняя ошибка Crawlbase.
 *
 * Ключ уходит только в query-параметре и не попадает ни в логи, ни в ответы.
 */

export const CRAWLBASE_DEFAULT_BASE_URL = "https://api.crawlbase.com";
export const CRAWLBASE_DEFAULT_TIMEOUT_MS = 90_000;

/** Заголовок с вердиктом Crawlbase по обходу. */
const CB_STATUS_HEADER = "cb_status";
/** Заголовок с HTTP-статусом целевого сайта. */
const ORIGINAL_STATUS_HEADER = "original_status";
/** Заголовок с финальным URL после редиректов. */
const FINAL_URL_HEADER = "url";

/**
 * HTTP-статусы, которые описывают сам запрос к API Crawlbase (токен, квота,
 * лимит, некорректные параметры). Их классифицирует общий http.ts, вердикт
 * cb_status здесь не применяется.
 */
const API_LEVEL_ERROR_STATUSES = new Set([400, 401, 402, 403, 429]);

export interface CrawlbaseClientOptions {
  /** По умолчанию env.CRAWLBASE_TOKEN. */
  token?: string;
  /** По умолчанию env.CRAWLBASE_BASE_URL (подмена в тестах на mock-сервер). */
  baseUrl?: string;
  /** По умолчанию env.CRAWLBASE_TIMEOUT_MS (90 с — рекомендация провайдера). */
  timeoutMs?: number;
}

export interface CrawlbaseResult {
  /** Тело ответа: HTML страницы или JSON встроенного экстрактора. */
  body: string;
  /** cb_status — вердикт Crawlbase по обходу (200 — успех). */
  cbStatus?: number;
  /** original_status — HTTP-статус целевого сайта. */
  originalStatus?: number;
  /** Финальный URL после редиректов. */
  finalUrl?: string;
  /** Адрес запроса без токена — попадает в логи и сырые ответы. */
  endpoint: string;
}

export class CrawlbaseClient {
  private readonly token?: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(options: CrawlbaseClientOptions = {}) {
    const token = (options.token ?? env.CRAWLBASE_TOKEN)?.trim();
    const baseUrl = (options.baseUrl ?? env.CRAWLBASE_BASE_URL).trim();

    this.token = token && token.length > 0 ? token : undefined;
    this.baseUrl = baseUrl.replace(/\/+$/, "") || CRAWLBASE_DEFAULT_BASE_URL;
    this.timeoutMs = options.timeoutMs ?? env.CRAWLBASE_TIMEOUT_MS;
  }

  /** HTML страницы без встроенного экстрактора. */
  async scrape(url: string): Promise<CrawlbaseResult> {
    return this.request(url);
  }

  /** JSON встроенного экстрактора Crawlbase (amazon-product-details и т.п.). */
  async scrapeWithExtractor(url: string, extractor: string): Promise<CrawlbaseResult> {
    return this.request(url, extractor);
  }

  private async request(url: string, extractor?: string): Promise<CrawlbaseResult> {
    if (!this.token) {
      throw new ProviderNotConfiguredError(
        "Crawlbase не настроен: не задан CRAWLBASE_TOKEN",
      );
    }

    const params = new URLSearchParams({ url });
    if (extractor) params.set("scraper", extractor);

    // Адрес без токена — в логи, сырые ответы и сообщения об ошибках.
    const endpoint = `${this.baseUrl}/?${params.toString()}`;
    const requestUrl = `${this.baseUrl}/?${new URLSearchParams({
      token: this.token,
      url,
      ...(extractor ? { scraper: extractor } : {}),
    }).toString()}`;

    const response = await httpRequest(requestUrl, {
      provider: "Crawlbase",
      method: "GET",
      timeoutMs: this.timeoutMs,
      headers: { accept: "text/html,application/json" },
      inspectResponse: (status, headers) => {
        assertCrawlbaseStatus(status, headers);
      },
    });

    return {
      body: response.body,
      cbStatus: readStatus(response.headers, CB_STATUS_HEADER),
      originalStatus: readStatus(response.headers, ORIGINAL_STATUS_HEADER),
      finalUrl: response.headers.get(FINAL_URL_HEADER) ?? undefined,
      endpoint,
    };
  }
}

/**
 * Проверка cb_status: Crawlbase возвращает вердикт обхода в заголовке, а
 * HTTP-статус API может быть 200 (успех) или 520 (обход не удался).
 */
export function assertCrawlbaseStatus(status: number, headers: Headers): void {
  // Ошибки уровня API (токен, квота, лимит, плохой запрос) классифицирует
  // общий http.ts — вердикт cb_status к ним не относится.
  if (API_LEVEL_ERROR_STATUSES.has(status)) return;

  const cbStatus = readStatus(headers, CB_STATUS_HEADER);

  // Без cb_status полагаемся только на HTTP-статус.
  if (cbStatus === undefined) return;

  assertCrawlbaseVerdict(cbStatus, readStatus(headers, ORIGINAL_STATUS_HEADER));
}

/**
 * Проверка вердикта обхода Crawlbase по cb_status и original_status.
 *
 * Используется и для заголовков ответа, и для JSON-конверта встроенного
 * экстрактора: провайдер дублирует статусы в теле ответа
 * (`{ original_status, cb_status, body }`), и там они тоже должны учитываться.
 */
export function assertCrawlbaseVerdict(
  cbStatus: number,
  originalStatus?: number,
): void {
  if (cbStatus === 200) {
    // Обход удался, но сайта могло не быть: original_status 404/410 —
    // товара по такому URL не существует.
    if (originalStatus === 404 || originalStatus === 410) {
      throw new InvalidScrapedDataError(
        `Crawlbase: страница не найдена (HTTP ${originalStatus})`,
      );
    }

    return;
  }

  if (cbStatus === 207) {
    throw new InvalidScrapedDataError(
      "Crawlbase: целевой сайт вернул пустую страницу (cb_status 207)",
    );
  }

  if (cbStatus === 704) {
    if (originalStatus === 404 || originalStatus === 410) {
      throw new InvalidScrapedDataError(
        `Crawlbase: страница не найдена (HTTP ${originalStatus})`,
      );
    }

    throw new ScraperError(
      `Crawlbase: сайт вернул HTTP ${originalStatus ?? "?"} (cb_status 704)`,
    );
  }

  if (cbStatus === 705) {
    throw new ScraperError("Crawlbase: сайт заблокировал запрос (cb_status 705)");
  }

  if (cbStatus === 706) {
    throw new RateLimitError("Crawlbase: сайт ограничил запросы (cb_status 706)");
  }

  if (cbStatus === 503) {
    throw new ScraperError("Crawlbase: распознан блок или капча (cb_status 503)");
  }

  if (cbStatus === 595) {
    throw new InvalidScrapedDataError(
      "Crawlbase: селектор на странице не найден (cb_status 595)",
    );
  }

  // 599 и прочие — внутренняя ошибка Crawlbase: повтор имеет смысл.
  throw new ScraperError(`Crawlbase: обход не удался (cb_status ${cbStatus})`);
}

/** Числовой заголовок статуса; undefined — заголовка нет или он не число. */
function readStatus(headers: Headers, name: string): number | undefined {
  const value = headers.get(name);
  if (!value) return undefined;

  const parsed = Number.parseInt(value, 10);

  return Number.isInteger(parsed) ? parsed : undefined;
}
