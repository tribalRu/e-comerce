import {
  InvalidScrapedDataError,
  type NormalizedItem,
  type ScraperAdapter,
} from "./base";
import { assertCrawlbaseVerdict, CrawlbaseClient } from "./crawlbase";
import {
  buildDescription,
  parseExtractorBody,
  pickArray,
  pickInteger,
  pickString,
  stringArray,
  validateNormalizedItem,
} from "./extractor";
import {
  bounded,
  cleanText,
  normalizeCurrency,
  normalizeImages,
  parsePrice,
} from "./normalize";
import { saveRawResponse } from "./raw-response";
import { extractSpecsFromFeatures } from "./specs";

/**
 * Адаптер Walmart через Crawlbase.
 *
 * Используется встроенный экстрактор `walmart-product-details`. Живой ответ
 * провайдера (25.11.2026) — конверт `{ original_status, cb_status, body }`,
 * где в `body` лежат поля `title`, `brand`, `price`, `currency`, `thumbnail`,
 * `images`, `description`, `features`.
 *
 * Цена до скидки (`originalPrice` провайдера) не сохраняется: в `originalPrice`
 * товара попадает текущая цена источника — именно её видит покупатель.
 * Валюта не конвертируется.
 */

export const WALMART_SOURCE = "walmart";
export const WALMART_EXTRACTOR = "walmart-product-details";

export class WalmartScraperAdapter implements ScraperAdapter {
  private readonly client: CrawlbaseClient;

  constructor(client: CrawlbaseClient = new CrawlbaseClient()) {
    this.client = client;
  }

  async fetch(url: string): Promise<NormalizedItem> {
    const result = await this.client.scrapeWithExtractor(url, WALMART_EXTRACTOR);
    const payload = parseExtractorBody(result.body, WALMART_SOURCE);

    // Статусы провайдера дублируются в теле ответа — учитываем и их.
    const cbStatus = pickInteger(payload.envelope.cb_status);
    if (cbStatus !== undefined) {
      assertCrawlbaseVerdict(cbStatus, pickInteger(payload.envelope.original_status));
    }

    await saveRawResponse({
      source: WALMART_SOURCE,
      url,
      data: payload.envelope,
      provider: { name: "Crawlbase", endpoint: result.endpoint },
      statusCode: result.originalStatus,
    });

    return parseWalmartProduct(payload.body, url);
  }
}

/**
 * Маппинг данных экстрактора Walmart в NormalizedItem.
 *
 * Название берётся из `title`. Остальные поля опциональны.
 */
export function parseWalmartProduct(data: unknown, url: string): NormalizedItem {
  const body =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};

  const name = bounded(cleanText(pickString(body, ["title", "name"])), 200);

  if (!name) {
    throw new InvalidScrapedDataError(
      "Walmart: экстрактор не вернул название товара (title)",
    );
  }

  const item: Record<string, unknown> = {
    name,
    images: normalizeImages(
      [
        pickString(body, ["thumbnail", "mainImage", "main_image"]),
        ...stringArray(pickArray(body, ["images"])),
      ],
      url,
    ),
    sourceUrl: url,
    source: WALMART_SOURCE,
  };

  const brand = bounded(cleanText(pickString(body, ["brand"])), 80);
  if (brand) item.brand = brand;

  const description = buildDescription(
    pickString(body, ["description"]),
    pickArray(body, ["features", "bulletPoints"]),
  );
  if (description) item.description = description;

  // Характеристики из features источника (EN): подписи склеены со значениями.
  const specs = extractSpecsFromFeatures(pickArray(body, ["features"]));
  if (Object.keys(specs).length > 0) item.specs = specs;

  // price — текущая цена источника. Цена до скидки (originalPrice провайдера)
  // намеренно не используется.
  const price = parsePrice(pickString(body, ["price", "rawPrice"]));
  if (price !== undefined) item.originalPrice = price;

  const currency =
    normalizeCurrency(pickString(body, ["currency"])) ??
    normalizeCurrency(pickString(body, ["price", "rawPrice"]));
  if (currency) item.originalCurrency = currency;

  return validateNormalizedItem(item, WALMART_SOURCE);
}
