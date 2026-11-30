import {
  InvalidScrapedDataError,
  normalizedItemSchema,
  type NormalizedItem,
} from "./base";
import { cleanText } from "./normalize";

/**
 * Общие помощники для встроенных экстракторов Crawlbase
 * (amazon-product-details, walmart-product-details).
 *
 * Фактический ответ провайдера (проверено на живых вызовах 25.11.2026) —
 * это «конверт»:
 *
 * ```json
 * {
 *   "original_status": 200,
 *   "pc_status": 200,
 *   "cb_status": 200,
 *   "url": "https://www.amazon.com/dp/B0CHX2XFLN",
 *   "domain_complexity": "moderate",
 *   "body": { "name": "...", "mainImage": "...", "images": [...] }
 * }
 * ```
 *
 * Полезная нагрузка лежит в `body`. Документация провайдера описывает
 * «плоский» ответ, поэтому разбор поддерживает оба варианта: если `body`
 * нет, полезной нагрузкой считается корень ответа.
 *
 * Имена полей тоже различаются: в живом ответе Amazon — `mainImage`,
 * `rawPrice`, `currency`, а не `main_image`. Поэтому адаптеры ищут поле по
 * списку вариантов (`pickString`, `pickArray`).
 */

/** Максимальная длина описания по контракту normalizedItemSchema. */
const MAX_DESCRIPTION_LENGTH = 20_000;

export interface ExtractorPayload {
  /** Ответ провайдера целиком (конверт). */
  envelope: Record<string, unknown>;
  /** Данные товара: `body` из конверта либо корень ответа. */
  body: Record<string, unknown>;
}

/** Разбор JSON-ответа экстрактора в конверт + полезную нагрузку. */
export function parseExtractorBody(
  body: string,
  source: string,
): ExtractorPayload {
  if (typeof body !== "string" || body.trim().length === 0) {
    throw new InvalidScrapedDataError(`${source}: Crawlbase вернул пустой ответ`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch (error) {
    throw new InvalidScrapedDataError(
      `${source}: ответ Crawlbase не является JSON`,
      { cause: error },
    );
  }

  const envelope = asRecord(parsed, source);
  const inner = envelope.body;
  const payload = isRecord(inner) ? inner : envelope;

  return { envelope, body: payload };
}

/** Объект с полями; всё остальное — ошибка данных (не повторяем). */
export function asRecord(value: unknown, source: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new InvalidScrapedDataError(
      `${source}: неожиданный формат данных экстрактора`,
    );
  }

  return value;
}

/** Первый непустой строковый вариант поля (имена полей могут отличаться). */
export function pickString(
  body: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const value = body[key];

    if (typeof value === "string" && value.trim().length > 0) return value;
  }

  return undefined;
}

/** Первый вариант поля, который является массивом. */
export function pickArray(
  body: Record<string, unknown>,
  keys: string[],
): unknown[] {
  for (const key of keys) {
    const value = body[key];

    if (Array.isArray(value)) return value;
  }

  return [];
}

/** Строковые элементы массива; не-строки отбрасываются. */
export function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return value.filter((entry): entry is string => typeof entry === "string");
}

/**
 * Описание товара: текст описания + список особенностей (буллеты).
 *
 * Порядок сохраняется: сначала текст, затем особенности по одной на строку.
 */
export function buildDescription(
  description: unknown,
  features: unknown,
): string | undefined {
  const parts: string[] = [];

  const text = cleanText(description);
  if (text) parts.push(text);

  const bullets = stringArray(features)
    .map((entry) => cleanText(entry))
    .filter((entry): entry is string => Boolean(entry));

  if (bullets.length > 0) parts.push(bullets.map((entry) => `• ${entry}`).join("\n"));

  const joined = parts.join("\n\n").trim();
  if (!joined) return undefined;

  return joined.length > MAX_DESCRIPTION_LENGTH
    ? `${joined.slice(0, MAX_DESCRIPTION_LENGTH - 1)}…`
    : joined;
}

/** Проверка собранных данных общей схемой контракта. */
export function validateNormalizedItem(
  item: Record<string, unknown>,
  source: string,
): NormalizedItem {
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

/** Целое число из значения ответа (null/строка с мусором → undefined). */
export function pickInteger(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isInteger(value) ? value : undefined;
  }

  if (typeof value !== "string") return undefined;

  const parsed = Number.parseInt(value.trim(), 10);

  return Number.isInteger(parsed) ? parsed : undefined;
}

/**
 * Значение из таблицы атрибутов источника («Brand Name» → «Barbie»).
 *
 * Crawlbase отдаёт поле `brand` пустым, а бренд лежит в паре подпись→значение.
 */
export function pickPairValue(pairs: unknown[], label: string): string | undefined {
  for (const pair of pairs) {
    if (!isRecord(pair)) continue;

    const name = pair.name ?? pair.label;
    if (typeof name !== "string") continue;
    if (name.trim().toLowerCase() !== label.toLowerCase()) continue;

    const value = pair.value;
    if (typeof value === "string" && value.trim() !== "") return value;
  }

  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
