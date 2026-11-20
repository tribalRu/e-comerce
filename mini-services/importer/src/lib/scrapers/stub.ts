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
 *   refresh-new-price  — при повторном запросе того же URL цена выше на 100
 *   refresh-new-images — при повторном запросе добавляется второе изображение
 *
 * «Повторный» — второй и последующие fetch одного URL в процессе воркера:
 * так проверяется именно refresh после первого импорта.
 *
 * Базовый адрес картинок можно подменить переменной окружения
 * STUB_IMAGE_BASE_URL (например, локальным HTTP-сервером в проверках).
 */

export const SLOW_SCRAPE_DELAY_MS = 8_000;

export class StubScraperAdapter implements ScraperAdapter {
  /** Сколько раз этот процесс уже запрашивал URL (для маркеров refresh). */
  private readonly fetchCounts = new Map<string, number>();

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

    const attempt = (this.fetchCounts.get(url) ?? 0) + 1;
    this.fetchCounts.set(url, attempt);

    return buildItem(url, source, attempt);
  }
}

function buildItem(url: string, source: string, attempt: number): NormalizedItem {
  const hash = createHash("sha256").update(url).digest("hex");
  const name = `Тестовый товар ${hash.slice(0, 8)}`;
  const basePrice = 10 + (Number.parseInt(hash.slice(8, 12), 16) % 990);
  const repeated = attempt > 1;
  const price =
    repeated && url.includes("refresh-new-price") ? basePrice + 100 : basePrice;
  const withPrice = !url.includes("no-price");
  const imageBase = (
    process.env.STUB_IMAGE_BASE_URL ?? "https://example.com/stub"
  ).replace(/\/+$/, "");
  const images = [
    { url: `${imageBase}/${hash.slice(0, 16)}.jpg`, alt: name },
  ];

  if (repeated && url.includes("refresh-new-images")) {
    images.push({
      url: `${imageBase}/${hash.slice(0, 16)}-new.jpg`,
      alt: `${name} (новое фото)`,
    });
  }

  return {
    name,
    brand: "StubBrand",
    description: `Описание товара ${name} (заглушка SCRAPER_MODE=stub)`,
    ...(withPrice ? { originalPrice: price, originalCurrency: "USD" } : {}),
    images,
    sourceUrl: url,
    source,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
