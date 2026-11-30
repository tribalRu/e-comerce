import {
  InvalidScrapedDataError,
  type NormalizedItem,
  type ScraperAdapter,
} from "./base";
import { FirecrawlClient } from "./firecrawl";
import { parseProductHtml, type ProductSelectors } from "./html-product";
import { saveRawResponse } from "./raw-response";

/**
 * Адаптер Mattel Creations через Firecrawl.
 *
 * Порядок источников (этап 5a): JSON-LD schema.org/Product → Open Graph/meta
 * → HTML-селекторы. На проверенных страницах Mattel цена есть только в
 * JSON-LD (offers.price + offers.priceCurrency), поэтому он первый.
 *
 * Firecrawl вызывается только за HTML: извлечение и нормализация — наши.
 */

export const MATTEL_SOURCE = "mattel";

/** Селекторы разметки Mattel (проверены на живых страницах). */
const MATTEL_SELECTORS: ProductSelectors = {
  name: ["h1", '[itemprop="name"]', ".product__title"],
  brand: ['[itemprop="brand"]', ".product__brand"],
  description: [
    '[itemprop="description"]',
    ".product-description",
    ".product__description",
    "#product-description",
  ],
  price: [
    '[itemprop="price"]',
    ".price__regular .price-item",
    ".price-item--regular",
    ".product__price",
    ".price",
  ],
  currency: ['[itemprop="priceCurrency"]', 'meta[itemprop="priceCurrency"]'],
  images: [
    // Галерея товара: старый макет (слайд-шоу) и новый (pv-gallery).
    // В pv-gallery у одного фото две картинки (мобильная/десктопная) —
    // берём первую, чтобы не грузить одно фото дважды.
    ".product__slide-image",
    ".pv-gallery__photo img:first-of-type",
    '[itemprop="image"]',
    ".product__media img",
    ".product-gallery img",
    ".product-single__photo img",
    'img[src*="/cdn/shop/files/"]',
  ],
};

export class MattelScraperAdapter implements ScraperAdapter {
  private readonly client: FirecrawlClient;

  constructor(client: FirecrawlClient = new FirecrawlClient()) {
    this.client = client;
  }

  async fetch(url: string): Promise<NormalizedItem> {
    const result = await this.client.scrape(url);
    const statusCode = result.metadata.statusCode;

    if (typeof statusCode === "number" && statusCode >= 400) {
      throw new InvalidScrapedDataError(
        `Mattel: страница вернула HTTP ${statusCode}`,
      );
    }

    await saveRawResponse({
      source: MATTEL_SOURCE,
      url,
      html: result.rawHtml,
      provider: { name: "Firecrawl", endpoint: result.endpoint },
      statusCode,
      creditsUsed: result.creditsUsed,
    });

    return parseMattelPage(result.rawHtml, url);
  }
}

/** Разбор страницы Mattel. Экспортируется для тестов на фикстурах. */
export function parseMattelPage(html: string, url: string): NormalizedItem {
  return parseProductHtml(html, url, {
    source: MATTEL_SOURCE,
    selectors: MATTEL_SELECTORS,
  });
}
