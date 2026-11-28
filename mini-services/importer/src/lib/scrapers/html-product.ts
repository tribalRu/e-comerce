import * as cheerio from "cheerio";
import {
  InvalidScrapedDataError,
  normalizedItemSchema,
  type NormalizedItem,
} from "./base";
import {
  bounded,
  cleanDescription,
  cleanText,
  firstDefined,
  normalizeCurrency,
  normalizeImages,
  parsePrice,
} from "./normalize";

/**
 * Общий разбор HTML страницы товара в NormalizedItem.
 *
 * Порядок источников (как в Mattel, Этап 5a):
 *   1. JSON-LD schema.org/Product — name, brand, description, image, offers;
 *   2. Open Graph и meta — og:title, og:description, og:image, product:price:*;
 *   3. HTML-селекторы источника — h1, [itemprop="price"], галерея и т.п.
 *
 * Используется источниками, у которых нет встроенного экстрактора у
 * провайдера: Mattel (Firecrawl) и Target (Crawlbase отдаёт HTML).
 */

type CheerioAPI = ReturnType<typeof cheerio.load>;

/** Селекторы HTML-разбора для конкретного источника. */
export interface ProductSelectors {
  name: string[];
  brand: string[];
  description: string[];
  price: string[];
  currency: string[];
  images: string[];
}

/** Селекторы по умолчанию — покрывают типовую разметку магазинов. */
export const DEFAULT_SELECTORS: ProductSelectors = {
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
    '[itemprop="image"]',
    ".product__media img",
    ".product-gallery img",
    '.product-single__photo img',
    'img[src*="/cdn/shop/files/"]',
  ],
};

interface Extracted {
  name?: string;
  brand?: string;
  description?: string;
  images: unknown[];
  price?: number;
  currency?: string;
}

export interface ParseProductHtmlOptions {
  /** Имя источника для сообщений об ошибках: "mattel", "target". */
  source: string;
  /** Переопределение селекторов по умолчанию. */
  selectors?: Partial<ProductSelectors>;
  /**
   * Название искать в DOM-селекторах раньше, чем в Open Graph/meta.
   *
   * Нужно там, где og:title содержит название магазина вместе с названием
   * товара (например, Target: «Target — Doll House Playset»), а собственный
   * селектор страницы содержит чистое название. JSON-LD остаётся приоритетом
   * в обоих режимах.
   */
  preferSelectors?: boolean;
}

/**
 * Разбор HTML страницы товара. Бросает InvalidScrapedDataError, если не
 * найдено имя товара или данные не прошли normalizedItemSchema.
 */
export function parseProductHtml(
  html: string,
  url: string,
  options: ParseProductHtmlOptions,
): NormalizedItem {
  const { source } = options;
  const selectors: ProductSelectors = {
    ...DEFAULT_SELECTORS,
    ...options.selectors,
  };

  if (typeof html !== "string" || html.trim().length === 0) {
    throw new InvalidScrapedDataError(`${source}: провайдер вернул пустой HTML`);
  }

  let $: CheerioAPI;
  try {
    $ = cheerio.load(html);
  } catch (error) {
    throw new InvalidScrapedDataError(`${source}: HTML не удалось разобрать`, {
      cause: error,
    });
  }

  const jsonLd = extractJsonLd($);
  const meta = extractMeta($);
  const dom = extractDom($, selectors);

  const name = bounded(
    firstDefined(
      options.preferSelectors
        ? [jsonLd.name, dom.name, meta.name]
        : [jsonLd.name, meta.name, dom.name],
    ),
    200,
  );

  if (!name) {
    throw new InvalidScrapedDataError(`${source}: на странице не найден name товара`);
  }

  const item: Record<string, unknown> = {
    name,
    images: normalizeImages(
      [...jsonLd.images, ...meta.images, ...dom.images],
      url,
    ),
    sourceUrl: url,
    source,
  };

  const brand = bounded(firstDefined([jsonLd.brand, meta.brand, dom.brand]), 80);
  if (brand) item.brand = brand;

  const description = firstDefined([
    jsonLd.description,
    meta.description,
    dom.description,
  ]);
  if (description) item.description = description;

  const originalPrice = firstDefined([jsonLd.price, meta.price, dom.price]);
  if (originalPrice !== undefined) item.originalPrice = originalPrice;

  const originalCurrency = firstDefined([
    jsonLd.currency,
    meta.currency,
    dom.currency,
  ]);
  if (originalCurrency) item.originalCurrency = originalCurrency;

  const parsed = normalizedItemSchema.safeParse(item);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "item"}: ${issue.message}`)
      .join("; ");

    throw new InvalidScrapedDataError(
      `${source}: данные не прошли проверку схемы (${details})`,
    );
  }

  return parsed.data;
}

// --- 1. JSON-LD -------------------------------------------------------------

function extractJsonLd($: CheerioAPI): Extracted {
  const result: Extracted = { images: [] };

  $('script[type="application/ld+json"]').each((_, element) => {
    const raw = $(element).text().trim();
    if (!raw) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Битый блок не должен ломать разбор остальных.
      return;
    }

    const product = findProductNode(parsed);
    if (!product) return;

    result.name ??= cleanText(product.name);
    result.brand ??= extractBrand(product.brand);
    result.description ??= cleanDescription(product.description);
    result.images.push(...extractImageValues(product.image));

    const offer = pickOffer(product.offers);
    if (offer) {
      result.price ??= parsePrice(offer.price);
      result.currency ??= normalizeCurrency(offer.priceCurrency);
    }
  });

  return result;
}

/** Ищет объект с @type: Product, включая вложенность в @graph и массивы. */
function findProductNode(
  value: unknown,
  depth = 0,
): Record<string, unknown> | null {
  if (depth > 5 || value === null || typeof value !== "object") return null;

  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findProductNode(entry, depth + 1);
      if (found) return found;
    }

    return null;
  }

  const node = value as Record<string, unknown>;
  const type = node["@type"];
  const types = Array.isArray(type) ? type : [type];

  if (
    types.some(
      (entry) => typeof entry === "string" && entry.toLowerCase() === "product",
    )
  ) {
    return node;
  }

  return findProductNode(node["@graph"], depth + 1);
}

function extractBrand(value: unknown): string | undefined {
  if (typeof value === "string") return cleanText(value);
  if (Array.isArray(value)) return extractBrand(value[0]);
  if (value && typeof value === "object") {
    return cleanText((value as Record<string, unknown>).name);
  }

  return undefined;
}

function extractImageValues(value: unknown): unknown[] {
  if (typeof value === "string") return [value];

  if (Array.isArray(value)) {
    return value.flatMap((entry) => extractImageValues(entry));
  }

  if (value && typeof value === "object") {
    const image = value as Record<string, unknown>;

    return [
      image.contentUrl,
      image.url,
      image.image,
      image.thumbnailUrl,
    ].flatMap((entry) => extractImageValues(entry));
  }

  return [];
}

function pickOffer(value: unknown): Record<string, unknown> | null {
  const offers = Array.isArray(value) ? value : [value];

  for (const entry of offers) {
    if (!entry || typeof entry !== "object") continue;

    const offer = entry as Record<string, unknown>;
    const spec = offer.priceSpecification;

    if (
      offer.price !== undefined ||
      offer.priceCurrency !== undefined ||
      offer.lowPrice !== undefined
    ) {
      return offer;
    }

    if (spec && typeof spec === "object") {
      const specification = spec as Record<string, unknown>;

      if (
        specification.price !== undefined ||
        specification.priceCurrency !== undefined
      ) {
        return {
          price: specification.price,
          priceCurrency: specification.priceCurrency,
        };
      }
    }
  }

  return null;
}

// --- 2. Open Graph / meta ---------------------------------------------------

function extractMeta($: CheerioAPI): Extracted {
  return {
    name: bounded(metaContent($, ["og:title", "twitter:title"]), 200),
    brand: bounded(metaContent($, ["product:brand", "og:brand"]), 80),
    description: cleanDescription(
      metaContent($, ["og:description", "twitter:description", "description"]),
    ),
    images: metaContentAll($, ["og:image:secure_url", "og:image", "twitter:image"]),
    price: parsePrice(metaContent($, ["product:price:amount", "og:price:amount"])),
    currency: normalizeCurrency(
      metaContent($, ["product:price:currency", "og:price:currency"]),
    ),
  };
}

function metaContent($: CheerioAPI, keys: string[]): string | undefined {
  for (const key of keys) {
    const value =
      $(`meta[property="${key}"]`).attr("content") ??
      $(`meta[name="${key}"]`).attr("content");
    const text = cleanText(value);

    if (text) return text;
  }

  return undefined;
}

/**
 * Все значения meta-тега по ключам, а не только первое.
 *
 * На страницах товара галерея часто отдаётся несколькими `og:image`
 * (Shopify — по одной метке на каждое фото). Раньше бралось только первое,
 * и товар терял остальные фото.
 */
function metaContentAll($: CheerioAPI, keys: string[]): string[] {
  const values: string[] = [];

  for (const key of keys) {
    $(`meta[property="${key}"]`).each((_, element) => {
      const text = cleanText($(element).attr("content"));
      if (text) values.push(text);
    });
    $(`meta[name="${key}"]`).each((_, element) => {
      const text = cleanText($(element).attr("content"));
      if (text) values.push(text);
    });
  }

  return values;
}

// --- 3. HTML-селекторы ------------------------------------------------------

function extractDom($: CheerioAPI, selectors: ProductSelectors): Extracted {
  const priceNode = firstNode($, selectors.price);
  const currencyNode = firstNode($, selectors.currency);

  return {
    name: bounded(
      cleanText(firstNode($, selectors.name)?.text()),
      200,
    ),
    brand: bounded(cleanText(firstNode($, selectors.brand)?.text()), 80),
    description: cleanDescription(firstNode($, selectors.description)?.text()),
    images: collectDomImages($, selectors.images),
    price: parsePrice(priceNode?.attr("content") ?? priceNode?.text()),
    currency: normalizeCurrency(
      currencyNode?.attr("content") ?? currencyNode?.text(),
    ),
  };
}

function firstNode($: CheerioAPI, selectors: string[]) {
  for (const selector of selectors) {
    const node = $(selector).first();
    if (node.length > 0) return node;
  }

  return null;
}

function collectDomImages($: CheerioAPI, selectors: string[]): unknown[] {
  const images: unknown[] = [];

  for (const selector of selectors) {
    $(selector).each((_, element) => {
      if (images.length >= 20) return false;

      const node = $(element);
      const srcset = node.attr("srcset") ?? node.attr("data-srcset");
      const fromSrcset = srcset?.split(",")[0]?.trim().split(/\s+/)[0];

      const url =
        node.attr("content") ??
        node.attr("src") ??
        node.attr("data-src") ??
        fromSrcset;

      if (url) images.push({ url, alt: node.attr("alt") });
    });
  }

  return images;
}
