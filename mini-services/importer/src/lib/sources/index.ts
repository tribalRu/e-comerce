import { UnsupportedSourceError, ValidationError } from "../api/errors";

/**
 * Определение источника товара по домену URL и нормализация ссылки.
 *
 * Поддерживаемые источники и их домены (включая поддомены вида shop.mattel.com
 * и www.amazon.com). Неизвестный или некорректный URL → UnsupportedSourceError,
 * которую API превращает в HTTP 400.
 */

export const SOURCE_DOMAINS = {
  amazon: ["amazon.com"],
  walmart: ["walmart.com"],
  target: ["target.com"],
  mattel: ["mattel.com"],
  youloveit: ["youloveit.com"],
  defalucy: ["defalucy.com"],
} as const;

export type SourceName = keyof typeof SOURCE_DOMAINS;

export function detectSource(rawUrl: string): SourceName {
  const hostname = extractHostname(rawUrl);

  if (!hostname) {
    throw new UnsupportedSourceError(rawUrl);
  }

  for (const source of Object.keys(SOURCE_DOMAINS) as SourceName[]) {
    const matches = SOURCE_DOMAINS[source].some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
    );

    if (matches) return source;
  }

  throw new UnsupportedSourceError(rawUrl);
}

/** Параметры, которые не влияют на товар и удаляются из ссылки. */
const TRACKING_PARAMS = new Set([
  "ref",
  "ref_",
  "tag",
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "yclid",
  "gbraid",
  "wbraid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "_ga",
  "_gl",
]);

const TRACKING_PREFIXES = ["utm_", "mtm_", "pk_", "hsa_"];

function isTrackingParam(name: string): boolean {
  const key = name.toLowerCase();
  return (
    TRACKING_PARAMS.has(key) ||
    TRACKING_PREFIXES.some((prefix) => key.startsWith(prefix))
  );
}

/**
 * Нормализованная ссылка используется и как Product.sourceUrl, и как
 * ImportItem.url. Убираем hash и трекинговые параметры, домен — в нижний
 * регистр. Amazon приводится к каноническому виду /dp/<ASIN>: без ASIN
 * ссылка бесполезна для скрапера, поэтому это 400.
 */
export function normalizeUrl(rawUrl: string, source: SourceName): string {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new ValidationError("Некорректный URL");
  }

  url.hash = "";
  url.hostname = url.hostname.toLowerCase();

  for (const key of [...url.searchParams.keys()]) {
    if (isTrackingParam(key)) url.searchParams.delete(key);
  }

  if (source === "amazon") {
    const asin = extractAmazonAsin(url.pathname);
    if (!asin) {
      throw new ValidationError(
        "Не удалось определить ASIN в ссылке Amazon (ожидается /dp/ или /gp/product/)",
      );
    }

    return `https://www.amazon.com/dp/${asin.toUpperCase()}`;
  }

  return url.toString();
}

/** ASIN — 10 латинских букв/цифр после /dp/ или /gp/product/. */
function extractAmazonAsin(pathname: string): string | null {
  const match = pathname.match(/(?:\/dp|\/gp\/product)\/([A-Za-z0-9]{10})(?:[/;]|$)/);
  return match ? match[1] : null;
}

/** Возвращает нормализованный хост (без www) либо null для некорректного URL. */
function extractHostname(rawUrl: string): string | null {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    return hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}
