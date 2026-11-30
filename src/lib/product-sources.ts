export type ProductSourceName =
  | "amazon"
  | "walmart"
  | "target"
  | "mattel"
  | "youloveit"
  | "toybytoy"
  | "translation";

/** Лимиты текста карточки — как в админской форме товара. */
export const MAX_NAME_LENGTH = 200;
export const MAX_DESCRIPTION_LENGTH = 2000;

export const SOURCE_PRIORITY: readonly ProductSourceName[] = [
  "toybytoy",
  "youloveit",
  "translation",
  "mattel",
  "amazon",
  "target",
  "walmart",
];

const DOMAIN_SOURCES = [
  ["amazon.com", "amazon"],
  ["walmart.com", "walmart"],
  ["target.com", "target"],
  ["mattel.com", "mattel"],
  ["youloveit.com", "youloveit"],
  ["toybytoy.com", "toybytoy"],
] as const;

export function detectProductSource(rawUrl: string): ProductSourceName | null {
  let hostname: string;
  try {
    hostname = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }

  for (const [domain, source] of DOMAIN_SOURCES) {
    if (
      hostname === domain ||
      (source !== "toybytoy" && hostname.endsWith(`.${domain}`))
    ) {
      return source;
    }
  }

  return null;
}

export function truncateToParagraphs(text: string, maxLength: number): string {
  if (!text.trim()) return "";
  if (text.length <= maxLength) return text;

  const normalized = text.replace(/\r\n/g, "\n");
  const paragraphs = normalized.split("\n\n");
  let result = "";
  for (const paragraph of paragraphs) {
    const candidate = result ? `${result}\n\n${paragraph}` : paragraph;
    if (candidate.length > maxLength) break;
    result = candidate;
  }

  const truncated = result.trim();
  if (truncated) return truncated;

  let clipped = normalized.slice(0, maxLength);
  const lastCodeUnit = clipped.charCodeAt(clipped.length - 1);
  if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff) {
    clipped = clipped.slice(0, -1);
  }

  const lastSpace = clipped.lastIndexOf(" ");
  return (lastSpace > 0 ? clipped.slice(0, lastSpace) : clipped).trim() || clipped;
}

export interface ProductSourcePhoto {
  url: string;
  sha256: string;
  sourceUrl: string;
}

export interface ProductSourceInfo {
  id: number;
  source: ProductSourceName;
  url: string;
  status: string;
  error: string | null;
  name: string | null;
  description: string | null;
  photos: ProductSourcePhoto[];
  fetchedAt: string | null;
}

/**
 * Строка с ссылкой импорта — её админ удалить не может.
 */
export function isImportSourceRow(
  row: { source: string; url: string },
  product: { sourceUrl: string | null },
): boolean {
  return product.sourceUrl !== null && row.url === product.sourceUrl;
}

/**
 * Системная строка источника: ссылка импорта или вариант перевода.
 * Такие строки админ не удаляет — сервер отказывает, интерфейс прячет кнопку.
 */
export function isSystemSourceRow(
  row: { source: string; url: string },
  product: { sourceUrl: string | null },
): boolean {
  return row.source === "translation" || isImportSourceRow(row, product);
}

/**
 * Текст ошибки API для админки: сервер отдаёт и { error: { code, message } },
 * и { error: "строка" } (requireAdmin).
 */
export async function apiErrorMessage(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string } | string;
  } | null;
  const error = body?.error;
  if (typeof error === "string") {
    return error.trim() === "" ? "Неизвестная ошибка" : error;
  }
  return error?.message ?? "Неизвестная ошибка";
}

export function pickVariant(
  sources: ProductSourceInfo[],
  field: "name" | "description",
): { value: string; source: ProductSourceName; sourceId: number } | null {
  const sorted = [...sources].sort((left, right) => {
    const leftPriority = SOURCE_PRIORITY.indexOf(left.source);
    const rightPriority = SOURCE_PRIORITY.indexOf(right.source);
    const leftRank = leftPriority === -1 ? Number.MAX_SAFE_INTEGER : leftPriority;
    const rightRank = rightPriority === -1 ? Number.MAX_SAFE_INTEGER : rightPriority;
    return leftRank - rightRank;
  });

  for (const source of sorted) {
    const value = source[field];
    if (value?.trim()) {
      return { value, source: source.source, sourceId: source.id };
    }
  }

  return null;
}
