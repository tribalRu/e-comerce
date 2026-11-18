import { createHash } from "node:crypto";
import { detectSource } from "../sources";
import {
  InvalidScrapedDataError,
  RateLimitError,
  ScraperError,
  type NormalizedItem,
  type ScraperAdapter,
} from "./base";

/**
 * Заглушка скрапера (SCRAPER_MODE=stub).
 *
 * Данные детерминированы: одинаковый URL всегда даёт одинаковые name/price,
 * поэтому проверки воспроизводимы. Маркеры в URL включают нужное поведение:
 *
 *   fail-invalid   — InvalidScrapedDataError (без повтора)
 *   fail-ratelimit — RateLimitError (повтор)
 *   fail-5xx       — ScraperError (повтор)
 *   no-price       — ответ без originalPrice/originalCurrency
 *   slow           — задержка 8 с (проверка graceful shutdown)
 */

export const SLOW_SCRAPE_DELAY_MS = 8_000;

export class StubScraperAdapter implements ScraperAdapter {
  async fetch(url: string): Promise<NormalizedItem> {
    const source = detectSource(url);

    if (url.includes("fail-invalid")) {
      throw new InvalidScrapedDataError(
        "Заглушка: источник вернул некорректные данные товара",
      );
    }

    if (url.includes("fail-ratelimit")) {
      throw new RateLimitError("Заглушка: источник ограничил частоту запросов");
    }

    if (url.includes("fail-5xx")) {
      throw new ScraperError("Заглушка: источник ответил ошибкой 5xx");
    }

    if (url.includes("slow")) {
      await sleep(SLOW_SCRAPE_DELAY_MS);
    }

    return buildItem(url, source);
  }
}

function buildItem(url: string, source: string): NormalizedItem {
  const hash = createHash("sha256").update(url).digest("hex");
  const name = `Тестовый товар ${hash.slice(0, 8)}`;
  const price = 10 + (Number.parseInt(hash.slice(8, 12), 16) % 990);
  const withPrice = !url.includes("no-price");

  return {
    name,
    brand: "StubBrand",
    description: `Описание товара ${name} (заглушка SCRAPER_MODE=stub)`,
    ...(withPrice ? { originalPrice: price, originalCurrency: "USD" } : {}),
    images: [{ url: `https://example.com/stub/${hash.slice(0, 16)}.jpg`, alt: name }],
    sourceUrl: url,
    source,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
