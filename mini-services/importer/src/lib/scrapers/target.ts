import type { NormalizedItem, ScraperAdapter } from "./base";
import { CrawlbaseClient } from "./crawlbase";
import { parseProductHtml, type ProductSelectors } from "./html-product";
import { saveRawResponse } from "./raw-response";

/**
 * Адаптер Target через Crawlbase.
 *
 * У Crawlbase нет встроенного экстрактора для Target, поэтому обходимся
 * обычным Crawling API: Crawlbase отдаёт HTML страницы, а разбираем мы его
 * сами — тем же модулем, что и Mattel (JSON-LD → Open Graph/meta → DOM).
 *
 * Порядок источников общий для HTML-страниц; целевые селекторы Target
 * (`data-test`) дополняют типовые.
 */

export const TARGET_SOURCE = "target";

/** Селекторы разметки Target. */
const TARGET_SELECTORS: ProductSelectors = {
  name: ['[data-test="product-title"]', "h1", '[itemprop="name"]'],
  brand: ['[data-test="product-brand"]', '[itemprop="brand"]', 'a[href*="/brand/"]'],
  description: [
    '[data-test="product-description"]',
    '[itemprop="description"]',
    "#product-description",
  ],
  price: ['[data-test="product-price"]', '[itemprop="price"]'],
  currency: [
    '[data-test="product-price"]',
    '[itemprop="priceCurrency"]',
    'meta[itemprop="priceCurrency"]',
  ],
  images: [
    '[data-test="product-image"] img',
    '[data-test="product-image"]',
    '[itemprop="image"]',
    ".product-image img",
  ],
};

export class TargetScraperAdapter implements ScraperAdapter {
  private readonly client: CrawlbaseClient;

  constructor(client: CrawlbaseClient = new CrawlbaseClient()) {
    this.client = client;
  }

  async fetch(url: string): Promise<NormalizedItem> {
    const result = await this.client.scrape(url);

    await saveRawResponse({
      source: TARGET_SOURCE,
      url,
      html: result.body,
      provider: { name: "Crawlbase", endpoint: result.endpoint },
      statusCode: result.originalStatus,
    });

    return parseTargetPage(result.body, url);
  }
}

/** Разбор страницы Target. Экспортируется для тестов на фикстурах. */
export function parseTargetPage(html: string, url: string): NormalizedItem {
  return parseProductHtml(html, url, {
    source: TARGET_SOURCE,
    selectors: TARGET_SELECTORS,
    // og:title у Target содержит название магазина («Target — Название»),
    // поэтому собственный селектор страницы важнее Open Graph.
    preferSelectors: true,
  });
}
