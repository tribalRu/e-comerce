import * as cheerio from "cheerio";
import { env } from "../env";
import { resolveFromRepoRoot } from "../paths";
import { normalizeSpecs } from "../spec-shape";
import {
  InvalidScrapedDataError,
  type NormalizedItem,
  type ScraperAdapter,
} from "./base";
import { validateNormalizedItem } from "./extractor";
import { bounded, cleanDescription, cleanText, normalizeCurrency, normalizeImages, parsePrice } from "./normalize";
import { saveRawResponse } from "./raw-response";
import { defaultYouLoveItPythonPath, runScript } from "./youloveit";

/**
 * Defa Lucy (defalucy.com) через curl_cffi.
 *
 * Обычный fetch сайт блокирует challenge'ем по TLS-отпечатку (403), поэтому
 * HTML загружает маленький Python-скрипт fetch_page.py в том же venv, что и
 * YouLoveIt-сайдкар. Разбор — обычный HTML/JSON-LD (cheerio): имя, описание,
 * цена, SKU и картинки из Product-разметки, характеристики из строк описания
 * вида «Sculpt: DF04».
 */

export const DEFALUCY_SOURCE = "defalucy";

const MAX_NAME_LENGTH = 200;

export class DefaLucyScraperAdapter implements ScraperAdapter {
  async fetch(url: string): Promise<NormalizedItem> {
    const scriptPath = resolveFromRepoRoot("services/youloveit-scraper/fetch_page.py");
    const payload = await runScript({
      pythonPath: defaultYouLoveItPythonPath(),
      scriptPath,
      url,
      timeoutMs: env.YOULOVEIT_TIMEOUT_MS,
    });

    if (
      typeof payload !== "object" ||
      payload === null ||
      (payload as { ok?: unknown }).ok !== true ||
      typeof (payload as { html?: unknown }).html !== "string"
    ) {
      const error = (payload as { error?: { message?: unknown } } | null)?.error;
      throw new InvalidScrapedDataError(
        `Defa Lucy: страница не загрузилась (${typeof error?.message === "string" ? error.message : "нет ответа"})`,
      );
    }

    const html = (payload as { html: string }).html;
    await saveRawResponse({
      source: DEFALUCY_SOURCE,
      url,
      html,
      provider: { name: "curl_cffi", endpoint: scriptPath },
    });

    return parseDefaLucyPage(html, url);
  }
}

/** Разбор страницы Defa Lucy. Экспортируется для тестов на фикстуре. */
export function parseDefaLucyPage(html: string, url: string): NormalizedItem {
  if (typeof html !== "string" || html.trim() === "") {
    throw new InvalidScrapedDataError("Defa Lucy: пустой HTML");
  }
  const $ = cheerio.load(html);
  const product = findProductLd($);
  if (!product) {
    throw new InvalidScrapedDataError("Defa Lucy: на странице нет JSON-LD Product");
  }

  const name = bounded(cleanText(product.name), MAX_NAME_LENGTH);
  if (!name) {
    throw new InvalidScrapedDataError("Defa Lucy: не найден name товара");
  }

  const rawDescription = typeof product.description === "string" ? product.description : "";
  const description = cleanDescription(rawDescription);
  const offer = pickOffer(product.offers);
  const images = [
    ...extractLdImages(product.image),
    ...galleryImages($),
  ];

  const item: Record<string, unknown> = {
    name,
    images: normalizeImages(images, url),
    sourceUrl: url,
    source: DEFALUCY_SOURCE,
  };
  if (description) item.description = description;

  const price = parsePrice(offer?.price);
  if (price !== undefined) item.originalPrice = price;
  const currency = normalizeCurrency(offer?.priceCurrency);
  if (currency) item.originalCurrency = currency;

  const sku = typeof offer?.sku === "string" ? offer.sku.trim().slice(0, 32) : "";
  if (sku) item.sourceCodes = { sku };

  const specs = normalizeSpecs(parseDefaLucySpecs(rawDescription));
  if (Object.keys(specs).length > 0) item.specs = specs;

  return validateNormalizedItem(item, DEFALUCY_SOURCE);
}

/**
 * Характеристики из строк описания вида «Sculpt: DF04».
 * Незнакомые подписи пропускаются (их можно добавить позже).
 */
export function parseDefaLucySpecs(description: string): Record<string, unknown> {
  const specs: Record<string, unknown> = {};

  for (const rawLine of description.split(/\r?\n/)) {
    const match = /^([A-Za-z][A-Za-z ]{1,30}):\s*(.+)$/.exec(rawLine.trim());
    if (!match) continue;
    const label = match[1].trim().toLowerCase();
    const value = match[2].trim();
    if (!value) continue;

    if (label === "edition size") {
      const size = Number.parseInt(value.replace(/[^\d]/g, ""), 10);
      if (Number.isInteger(size)) specs.editionSize = size;
    } else if (label === "hair") {
      const material = /\b(Saran|Nylon|Kanekalon)\b/i.exec(value)?.[1];
      if (material) specs.hairMaterial = material;
      const color = value.replace(/\b(Saran|Nylon|Kanekalon)\b/gi, "").replace(/\s+/g, " ").trim();
      if (color) specs.hairColor = color;
    } else if (label === "eyelashes") {
      specs.eyelashes = value;
    } else if (label === "sculpt") {
      specs.sculpt = value;
    } else if (label === "body") {
      const bodyType = (value.split(/\bwith\b/i)[0] ?? value).replace(/[™®]/g, "").trim();
      if (bodyType) specs.bodyType = bodyType;
      const points = /(\d+)\s*points?/i.exec(value)?.[1];
      if (points) specs.articulation = `${points} точек артикуляции`;
    } else if (label === "skintone" || label === "skin tone") {
      specs.skinTone = value;
    } else if (label === "fashion") {
      specs.fashion = value;
    } else if (label === "accessories") {
      specs.accessories = value;
    }
  }

  return specs;
}

// --- JSON-LD ---------------------------------------------------------------

function findProductLd($: cheerio.CheerioAPI): Record<string, unknown> | null {
  const scripts = $('script[type="application/ld+json"]');
  for (let index = 0; index < scripts.length; index += 1) {
    const raw = $(scripts[index]).text().trim();
    if (!raw) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    const found = findProductNode(parsed);
    if (found) return found;
  }
  return null;
}

function findProductNode(value: unknown, depth = 0): Record<string, unknown> | null {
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
  if (types.some((entry) => typeof entry === "string" && entry.toLowerCase() === "product")) {
    return node;
  }
  return findProductNode(node["@graph"], depth + 1);
}

function extractLdImages(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap((entry) => extractLdImages(entry));
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return [record.url, record.contentUrl].flatMap((entry) => extractLdImages(entry));
  }
  return [];
}

function pickOffer(value: unknown): Record<string, unknown> | null {
  const offers = Array.isArray(value) ? value : [value];
  for (const entry of offers) {
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      return entry as Record<string, unknown>;
    }
  }
  return null;
}

/** Галерея товара из разметки Shopify (cdn/shop/files) */
function galleryImages($: cheerio.CheerioAPI): string[] {
  const urls: string[] = [];
  $('img[src*="cdn/shop/files"]').each((_, element) => {
    const src = $(element).attr("src");
    if (src) urls.push(src);
  });
  return urls;
}
