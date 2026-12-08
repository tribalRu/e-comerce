import {
  InvalidScrapedDataError,
  ScraperError,
  type NormalizedItem,
  type ScraperAdapter,
} from "./base";
import { assertCrawlbaseVerdict, CrawlbaseClient } from "./crawlbase";
import {
  buildDescription,
  parseExtractorBody,
  pickArray,
  pickInteger,
  pickPairValue,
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
import { extractSpecsFromPairs } from "./specs";

/**
 * Адаптер Amazon через Crawlbase.
 *
 * Используется встроенный экстрактор `amazon-product-details`. Живой ответ
 * провайдера (25.11.2026) — конверт `{ original_status, cb_status, body }`,
 * где в `body` лежат поля `name`, `brand`, `price`, `rawPrice`, `currency`,
 * `mainImage`, `images`, `highResolutionImages`, `features`, `description`.
 * Документация провайдера описывает «плоский» ответ — поддержаны оба вида.
 *
 * Валюта не конвертируется: `originalPrice` хранит цену источника, `price` в
 * рублях администратор заполняет вручную на сайте.
 */

export const AMAZON_SOURCE = "amazon";
export const AMAZON_EXTRACTOR = "amazon-product-details";

export class AmazonScraperAdapter implements ScraperAdapter {
  private readonly client: CrawlbaseClient;

  constructor(client: CrawlbaseClient = new CrawlbaseClient()) {
    this.client = client;
  }

  async fetch(url: string): Promise<NormalizedItem> {
    const result = await this.client.scrapeWithExtractor(url, AMAZON_EXTRACTOR);
    const payload = parseExtractorBody(result.body, AMAZON_SOURCE);

    // Статусы провайдера дублируются в теле ответа — учитываем и их.
    const cbStatus = pickInteger(payload.envelope.cb_status);
    if (cbStatus !== undefined) {
      assertCrawlbaseVerdict(cbStatus, pickInteger(payload.envelope.original_status));
    }

    await saveRawResponse({
      source: AMAZON_SOURCE,
      url,
      data: payload.envelope,
      provider: { name: "Crawlbase", endpoint: result.endpoint },
      statusCode: result.originalStatus,
    });

    return parseAmazonProduct(payload.body, url);
  }
}

/**
 * Маппинг данных экстрактора Amazon в NormalizedItem.
 *
 * `name` обязателен: без него товар определить нельзя. Цена и картинки могут
 * отсутствовать — это не ошибка (импорт продолжится, price на сайте останется 0).
 */
export function parseAmazonProduct(data: unknown, url: string): NormalizedItem {
  const isObject = data !== null && typeof data === "object" && !Array.isArray(data);
  const body = isObject ? (data as Record<string, unknown>) : {};

  const name = bounded(cleanText(pickString(body, ["name", "title"])), 200);

  if (!name) {
    // Не-объект: битый ответ экстрактора, повтор не поможет.
    if (!isObject) {
      throw new InvalidScrapedDataError("Amazon: неожиданный формат данных экстрактора");
    }
    // Повторяемая ошибка: Amazon иногда отвечает 301 на служебную /clp/-
    // страницу с пустым товаром, а следующий вызов отдаёт нормальную карточку.
    throw new ScraperError(
      "Amazon: экстрактор не вернул название товара (name)",
    );
  }

  const item: Record<string, unknown> = {
    name,
    images: normalizeImages(
      [
        pickString(body, ["mainImage", "main_image"]),
        ...stringArray(pickArray(body, ["highResolutionImages"])),
        ...stringArray(pickArray(body, ["images"])),
      ],
      url,
    ),
    sourceUrl: url,
    source: AMAZON_SOURCE,
  };

  // Crawlbase отдаёт `brand` пустым: бренд берём из таблицы атрибутов.
  const brand =
    bounded(cleanText(pickString(body, ["brand"])), 80) ||
    bounded(
      cleanText(
        pickPairValue(pickArray(body, ["productInformation"]), "Brand Name"),
      ),
      80,
    );
  if (brand) item.brand = brand;

  const description = buildDescription(
    pickString(body, ["description"]),
    pickArray(body, ["features", "bulletPoints"]),
  );
  if (description) item.description = description;

  // Характеристики из таблицы атрибутов источника (EN).
  const infoPairs = pickArray(body, ["productInformation"]);
  // Урезанная страница (Amazon отдал служебную оболочку /clp/): нет ни
  // таблицы атрибутов, ни бренда. Повтор обычно отдаёт полную карточку,
  // поэтому это повторяемая ошибка, а не пустой товар.
  const byLine = body.byLineInfo;
  const byLineName =
    typeof byLine === "object" && byLine !== null
      ? (byLine as Record<string, unknown>).name
      : undefined;
  const hasImages =
    pickArray(body, ["images", "highResolutionImages"]).length > 0 ||
    Boolean(pickString(body, ["mainImage", "main_image"]));
  if (
    infoPairs.length === 0 &&
    !brand &&
    !bounded(cleanText(byLineName), 80) &&
    !hasImages
  ) {
    throw new ScraperError(
      "Amazon: страница без таблицы характеристик (productInformation)",
    );
  }

  const specs = extractSpecsFromPairs(infoPairs);
  if (Object.keys(specs).length > 0) item.specs = specs;

  // Коды площадок для учёта: артикул Mattel (номер модели) и UPC.
  // Артикул берём только когда производитель действительно Mattel.
  const manufacturer = pickPairValue(infoPairs, "Manufacturer") ?? "";
  const modelNumber =
    pickPairValue(infoPairs, "Model Number") ??
    pickPairValue(infoPairs, "Manufacturer Part Number");
  const upc = pickPairValue(infoPairs, "UPC");
  const sourceCodes: Record<string, string> = {};
  if (/mattel/i.test(manufacturer) && modelNumber?.trim()) {
    sourceCodes.mattel = modelNumber.trim().toUpperCase();
  }
  if (upc && /^\d{8,14}$/.test(upc.trim())) sourceCodes.upc = upc.trim();
  if (Object.keys(sourceCodes).length > 0) item.sourceCodes = sourceCodes;

  // price — текущая цена источника, rawPrice — запасной вариант.
  // originalPrice провайдера не берём: это цена до скидки.
  const price = parsePrice(pickString(body, ["price", "rawPrice"]));
  if (price !== undefined) item.originalPrice = price;

  const currency =
    normalizeCurrency(pickString(body, ["currency"])) ??
    normalizeCurrency(pickString(body, ["price", "rawPrice"]));
  if (currency) item.originalCurrency = currency;

  return validateNormalizedItem(item, AMAZON_SOURCE);
}
