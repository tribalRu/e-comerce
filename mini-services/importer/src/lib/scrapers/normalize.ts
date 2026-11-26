import type { NormalizedImage } from "./base";

/**
 * Общая нормализация значений из разных источников (JSON-LD, Open Graph,
 * HTML). Адаптеры вызывают её до валидации normalizedItemSchema, поэтому
 * схема видит уже чистые строки, числа и абсолютные http/https URL.
 */

const WHITESPACE = /[\s\u00a0\u2007\u202f]+/g;
const HTML_TAG = /<[^>]*>/g;
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** trim + схлопывание любых пробелов (включая неразрывные) в один. */
export function collapseWhitespace(value: string): string {
  return value.replace(WHITESPACE, " ").trim();
}

/** Текст без HTML-тегов и сущностей; undefined для пустого значения. */
export function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;

  const text = collapseWhitespace(decodeEntities(value.replace(HTML_TAG, " ")));

  return text.length > 0 ? text : undefined;
}

/** Описание: без тегов, с ограничением длины контракта (20 000). */
export function cleanDescription(value: unknown, maxLength = 20_000): string | undefined {
  const text = cleanText(value);
  if (!text) return undefined;

  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/**
 * Цена → number. Понимает числа и строки вида "$80.00", "1,234.56",
 * "1.234,56 €". Запятая как десятичный разделитель поддерживается:
 * разделителем считается последний знак, за которым 1–2 цифры.
 */
export function parsePrice(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  }

  if (typeof value !== "string") return undefined;

  const digits = value.replace(/[^\d.,-]/g, "");
  if (!/\d/.test(digits)) return undefined;

  const decimal = /([.,])(\d{1,2})$/.exec(digits);
  const normalized = decimal
    ? `${digits.slice(0, digits.length - decimal[0].length).replace(/[.,]/g, "")}.${decimal[2]}`
    : digits.replace(/[.,]/g, "");

  const price = Number(normalized);

  return Number.isFinite(price) && price >= 0 ? price : undefined;
}

const CURRENCY_SYMBOLS: Array<[string, string]> = [
  ["US$", "USD"],
  ["$", "USD"],
  ["€", "EUR"],
  ["£", "GBP"],
  ["¥", "JPY"],
  ["₽", "RUB"],
];

/** Валюта → ISO-код верхним регистром (USD, EUR). */
export function normalizeCurrency(value: unknown): string | undefined {
  const text = cleanText(value);
  if (!text) return undefined;

  for (const [symbol, code] of CURRENCY_SYMBOLS) {
    if (text.includes(symbol)) return code;
  }

  const letters = text.replace(/[^A-Za-z]/g, "").toUpperCase();

  return letters.length >= 3 && letters.length <= 8 ? letters : undefined;
}

/**
 * Относительный URL → абсолютный. Разрешены только http/https;
 * data:, javascript:, ftp: и пустые значения отбрасываются.
 */
export function toAbsoluteHttpUrl(
  value: unknown,
  baseUrl: string,
): string | undefined {
  if (typeof value !== "string") return undefined;

  const candidate = decodeEntities(value).trim();
  if (!candidate) return undefined;

  const withProtocol = candidate.startsWith("//") ? `https:${candidate}` : candidate;

  try {
    const url = new URL(withProtocol, baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;

    return url.toString();
  } catch {
    return undefined;
  }
}

export interface ImageCandidate {
  url?: unknown;
  alt?: unknown;
}

/**
 * Картинки: абсолютные http/https URL, без дублей (по URL), максимум limit.
 * alt сохраняется, если он есть и не совпадает с самой ссылкой.
 */
export function normalizeImages(
  candidates: Array<unknown>,
  baseUrl: string,
  limit = 50,
): NormalizedImage[] {
  const result: NormalizedImage[] = [];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    if (result.length >= limit) break;

    const image =
      typeof candidate === "string"
        ? { url: candidate }
        : isImageCandidate(candidate)
          ? candidate
          : null;

    if (!image) continue;

    const url = toAbsoluteHttpUrl(image.url, baseUrl);
    if (!url) continue;

    // Один и тот же файл может прийти как http:// и https:// — это дубль.
    const key = dedupeKey(url);
    if (seen.has(key)) continue;

    seen.add(key);

    const alt = cleanText(image.alt);
    result.push(alt && alt !== url ? { url, alt } : { url });
  }

  return result;
}

function dedupeKey(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host.toLowerCase()}${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

function isImageCandidate(value: unknown): value is ImageCandidate {
  return typeof value === "object" && value !== null;
}

/** Декодирует базовые HTML-сущности (URL часто приходит как &amp;). */
export function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    const key = entity.toLowerCase();

    if (key.startsWith("#")) {
      const code = key.startsWith("#x")
        ? Number.parseInt(key.slice(2), 16)
        : Number.parseInt(key.slice(1), 10);

      return Number.isInteger(code) && code > 0 ? String.fromCodePoint(code) : match;
    }

    return NAMED_ENTITIES[key] ?? match;
  });
}

/**
 * Обрезает строку до максимальной длины контракта.
 *
 * Длинные названия и описания не отбрасываются: вместо них сохраняется
 * усечённый текст с многоточием, чтобы администратор видел, что поле было.
 */
export function bounded(
  value: string | undefined,
  maxLength: number,
): string | undefined {
  if (!value) return undefined;

  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
}

/** Первое непустое значение из списка кандидатов. */
export function firstDefined<T>(values: Array<T | undefined | null>): T | undefined {
  for (const value of values) {
    if (value !== undefined && value !== null) return value;
  }

  return undefined;
}
