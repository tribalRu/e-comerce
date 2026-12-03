/**
 * Коды площадок из URL товара (этап 9): детерминированное извлечение без
 * запросов к источнику. Адаптер может дополнить/уточнить коды из тела
 * страницы — его значения приоритетнее (merge в processor.ts).
 */

import type { ScrapedSourceCodes } from "./base";

/** ASIN Amazon: /dp/<ASIN> или /gp/product/<ASIN>, 10 букв-цифр */
const AMAZON_ASIN = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i;
/** TCIN Target: /p/<slug>/A-<TCIN> */
const TARGET_TCIN = /\/A-(\d{6,12})/i;
/** DPCI Target: query-параметр DPCI=<ddd-pp-fff> */
const TARGET_DPCI = /DPCI=(\d{3}-\d{2}-\d{3})/i;
/** Walmart item id: /ip/<slug>/<числовой id> */
const WALMART_ITEM = /\/ip\/[^/]*\/(\d{5,15})/i;
/** Артикул Mattel: сегмент пути /product/<SKU>.html */
const MATTEL_SKU = /\/product\/([A-Za-z0-9]{4,32})(?:\.html)?/i;
/** Артикул Mattel из слага Shopify: /products/<name>-<sku> — sku = хвостовой
 *  токен целиком (буквы 2-5 + цифры 2-4), иначе код не выдумывается. */
const MATTEL_SLUG_SKU = /\/products\/(?:[a-z0-9]+-)*([a-z]{2,5}\d{2,4})\/?$/i;

/**
 * Извлекает коды из URL. Возвращает только найденное — пустой объект
 * означает «из URL ничего не извлекли».
 */
export function extractSourceCodes(
  source: string,
  url: string,
): Partial<ScrapedSourceCodes> {
  const codes: Partial<ScrapedSourceCodes> = {};

  try {
    const parsed = new URL(url);

    if (source === "amazon") {
      const asin = AMAZON_ASIN.exec(parsed.pathname)?.[1];
      if (asin) codes.amazon = asin.toUpperCase();
    }

    if (source === "target") {
      const tcin = TARGET_TCIN.exec(parsed.pathname)?.[1];
      if (tcin) codes.target = tcin;
      const dpci = TARGET_DPCI.exec(parsed.search)?.[1];
      if (dpci && !codes.target) codes.target = dpci;
    }

    if (source === "walmart") {
      const itemId = WALMART_ITEM.exec(parsed.pathname)?.[1];
      if (itemId) codes.walmart = itemId;
    }

    if (source === "mattel") {
      const sku =
        MATTEL_SKU.exec(parsed.pathname)?.[1] ??
        MATTEL_SLUG_SKU.exec(parsed.pathname)?.[1];
      if (sku) codes.mattel = sku.toUpperCase();
    }
  } catch {
    // Некорректный URL: кодов нет — адаптер/LLM добавят из тела страницы
  }

  return codes;
}

/**
 * Объединяет коды из URL и коды адаптера: адаптер приоритетнее,
 * URL-коды добавляются только для площадок, где адаптер ничего не дал.
 */
export function mergeSourceCodes(
  fromUrl: Partial<ScrapedSourceCodes>,
  fromAdapter: Partial<ScrapedSourceCodes> | undefined,
): Partial<ScrapedSourceCodes> {
  return { ...fromUrl, ...fromAdapter };
}
