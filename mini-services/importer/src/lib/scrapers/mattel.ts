import * as cheerio from "cheerio";
import {
  InvalidScrapedDataError,
  normalizedItemSchema,
  type NormalizedItem,
  type ScraperAdapter,
} from "./base";
import { FirecrawlClient } from "./firecrawl";
import {
  cleanDescription,
  cleanText,
  firstDefined,
  normalizeCurrency,
  normalizeImages,
  parsePrice,
} from "./normalize";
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

type CheerioAPI = ReturnType<typeof cheerio.load>;

interface Extracted {
  name?: string;
  brand?: string;
  description?: string;
  images: unknown[];
  price?: number;
  currency?: string;
}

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
  if (typeof html !== "string" || html.trim().length === 0) {
    throw new InvalidScrapedDataError("Mattel: Firecrawl вернул пустой HTML");
  }

  let $: CheerioAPI;
  try {
    $ = cheerio.load(html);
  } catch (error) {
    throw new InvalidScrapedDataError("Mattel: HTML не удалось разобрать", {
      cause: error,
    });
  }

  const jsonLd = extractJsonLd($);
  const meta = extractMeta($);
  const dom = extractDom($);

  const name = bounded(
    firstDefined([jsonLd.name, meta.name, dom.name]),
    200,
  );

  if (!name) {
    throw new InvalidScrapedDataError("Mattel: на странице не найден name товара");
  }

  const item: Record<string, unknown> = {
    name,
    images: normalizeImages(
      [...jsonLd.images, ...meta.images, ...dom.images],
      url,
    ),
    sourceUrl: url,
    source: MATTEL_SOURCE,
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
      `Mattel: данные не прошли проверку схемы (${details})`,
    );
  }

  return parsed.data;
}

function bounded(value: string | undefined, maxLength: number): string | undefined {
  if (!value) return undefined;

  return value.length > maxLength
    ? `${value.slice(0, maxLength - 1)}…`
    : value;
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
    name: bounded(
      metaContent($, ["og:title", "twitter:title"]),
      200,
    ),
    brand: bounded(metaContent($, ["product:brand", "og:brand"]), 80),
    description: cleanDescription(
      metaContent($, ["og:description", "twitter:description", "description"]),
    ),
    images: [
      metaContent($, ["og:image:secure_url"]),
      metaContent($, ["og:image"]),
      metaContent($, ["twitter:image"]),
    ].filter((value): value is string => Boolean(value)),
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

// --- 3. HTML-селекторы ------------------------------------------------------

function extractDom($: CheerioAPI): Extracted {
  const priceNode = firstNode($, [
    '[itemprop="price"]',
    ".price__regular .price-item",
    ".price-item--regular",
    ".product__price",
    ".price",
  ]);

  const currencyNode = firstNode($, [
    '[itemprop="priceCurrency"]',
    'meta[itemprop="priceCurrency"]',
  ]);

  return {
    name: bounded(
      cleanText(firstNode($, ["h1", '[itemprop="name"]', ".product__title"])?.text()),
      200,
    ),
    brand: bounded(cleanText(firstNode($, ['[itemprop="brand"]', ".product__brand"])?.text()), 80),
    description: cleanDescription(
      firstNode($, [
        '[itemprop="description"]',
        ".product-description",
        ".product__description",
        "#product-description",
      ])?.text(),
    ),
    images: collectDomImages($),
    price: parsePrice(
      priceNode?.attr("content") ?? priceNode?.text(),
    ),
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

function collectDomImages($: CheerioAPI): unknown[] {
  const images: unknown[] = [];
  const selectors = [
    '[itemprop="image"]',
    ".product__media img",
    ".product-gallery img",
    '.product-single__photo img',
    'img[src*="/cdn/shop/files/"]',
  ];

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
