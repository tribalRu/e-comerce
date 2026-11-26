import { env } from "../env";
import { InvalidScrapedDataError, ProviderNotConfiguredError } from "./base";
import { httpRequest } from "./http";

/**
 * Клиент Firecrawl v2 (https://docs.firecrawl.dev/api-reference/endpoint/scrape).
 *
 * Контракт сверен реальным вызовом:
 *   POST {base}/v2/scrape
 *   Authorization: Bearer <FIRECRAWL_API_KEY>
 *   { url, formats: ["rawHtml"], onlyMainContent: false }
 *   → { success: true, data: { rawHtml, metadata } }
 *
 * Запрашивается только HTML: LLM-извлечение (formats: ["json"]) не
 * используется, данные разбирает адаптер источника.
 */

export const FIRECRAWL_DEFAULT_BASE_URL = "https://api.firecrawl.dev";
export const FIRECRAWL_SCRAPE_PATH = "/v2/scrape";
export const FIRECRAWL_SEARCH_PATH = "/v2/search";

export interface FirecrawlMetadata {
  title?: string;
  statusCode?: number;
  url?: string;
  sourceURL?: string;
  contentType?: string;
  creditsUsed?: number;
}

export interface FirecrawlScrapeResult {
  rawHtml: string;
  metadata: FirecrawlMetadata;
  creditsUsed?: number;
  /** Полный адрес эндпоинта — для сохранения в сыром ответе. */
  endpoint: string;
}

/** Строка поисковой выдачи Firecrawl (этап 9: фолбек mattel.com). */
export interface FirecrawlSearchHit {
  url: string;
  title: string;
  description?: string;
}

interface FirecrawlResponseBody {
  success?: boolean;
  data?: {
    rawHtml?: unknown;
    metadata?: FirecrawlMetadata;
    web?: unknown;
  };
  error?: string;
}

export interface FirecrawlClientOptions {
  /** По умолчанию env.FIRECRAWL_API_KEY. */
  apiKey?: string;
  /** По умолчанию env.FIRECRAWL_BASE_URL (подмена в тестах на mock-сервер). */
  baseUrl?: string;
  /** По умолчанию HTTP_TIMEOUT_MS (30 с); в тестах — короче. */
  timeoutMs?: number;
}

export class FirecrawlClient {
  private readonly apiKey?: string;
  private readonly baseUrl: string;
  private readonly timeoutMs?: number;

  constructor(options: FirecrawlClientOptions = {}) {
    const apiKey = (options.apiKey ?? env.FIRECRAWL_API_KEY)?.trim();
    const baseUrl = (options.baseUrl ?? env.FIRECRAWL_BASE_URL).trim();

    this.apiKey = apiKey && apiKey.length > 0 ? apiKey : undefined;
    this.baseUrl = baseUrl.replace(/\/+$/, "") || FIRECRAWL_DEFAULT_BASE_URL;
    this.timeoutMs = options.timeoutMs;
  }

  get endpoint(): string {
    return `${this.baseUrl}${FIRECRAWL_SCRAPE_PATH}`;
  }

  get searchEndpoint(): string {
    return `${this.baseUrl}${FIRECRAWL_SEARCH_PATH}`;
  }

  /**
   * Поиск страниц у источника (этап 9): фолбек картинок/описания mattel.com.
   * Возвращает только валидные HTTP(S)-ссылки с заголовками; пустой список —
   * не ошибка (совпадений не нашлось).
   */
  async search(query: string, limit = 5): Promise<FirecrawlSearchHit[]> {
    if (!this.apiKey) {
      throw new ProviderNotConfiguredError(
        "Firecrawl не настроен: не задан FIRECRAWL_API_KEY",
      );
    }

    const trimmed = query.trim();
    if (trimmed === "") return [];

    const response = await httpRequest(this.searchEndpoint, {
      provider: "Firecrawl",
      method: "POST",
      ...(this.timeoutMs !== undefined ? { timeoutMs: this.timeoutMs } : {}),
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({ query: trimmed, limit }),
    });

    const payload = parseBody(response.body);
    if (payload.success === false) {
      throw new InvalidScrapedDataError("Firecrawl search вернул ошибку");
    }

    const web = payload.data?.web;
    if (!Array.isArray(web)) return [];

    const hits: FirecrawlSearchHit[] = [];
    for (const item of web) {
      if (typeof item !== "object" || item === null) continue;
      const record = item as Record<string, unknown>;
      const url = typeof record.url === "string" ? record.url.trim() : "";
      const title = typeof record.title === "string" ? record.title.trim() : "";
      if (url === "" || !/^https?:\/\//i.test(url)) continue;
      const description =
        typeof record.description === "string" ? record.description.trim() : undefined;
      hits.push({
        url,
        title: title.slice(0, 300) || url,
        ...(description !== undefined && description !== "" ? { description } : {}),
      });
      if (hits.length >= limit) break;
    }

    return hits;
  }

  async scrape(url: string): Promise<FirecrawlScrapeResult> {
    if (!this.apiKey) {
      throw new ProviderNotConfiguredError(
        "Firecrawl не настроен: не задан FIRECRAWL_API_KEY",
      );
    }

    const response = await httpRequest(this.endpoint, {
      provider: "Firecrawl",
      method: "POST",
      ...(this.timeoutMs !== undefined ? { timeoutMs: this.timeoutMs } : {}),
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        url,
        formats: ["rawHtml"],
        onlyMainContent: false,
      }),
    });

    const payload = parseBody(response.body);
    const rawHtml = payload.data?.rawHtml;

    if (
      payload.success === false ||
      typeof rawHtml !== "string" ||
      rawHtml.trim().length === 0
    ) {
      throw new InvalidScrapedDataError("Firecrawl не вернул HTML страницы");
    }

    const metadata = payload.data?.metadata ?? {};

    return {
      rawHtml,
      metadata,
      creditsUsed: metadata.creditsUsed,
      endpoint: this.endpoint,
    };
  }
}

function parseBody(body: string): FirecrawlResponseBody {
  try {
    return JSON.parse(body) as FirecrawlResponseBody;
  } catch {
    throw new InvalidScrapedDataError(
      "Firecrawl вернул ответ, который не удалось разобрать как JSON",
    );
  }
}
