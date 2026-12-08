import { normalizeSpecs, SPEC_FIELDS } from "../spec-shape";

/**
 * Детерминированный разбор характеристик источника в поля карточки.
 *
 * Amazon отдаёт пары «подпись → значение» (`productInformation`), Walmart —
 * строки, где подпись склеена со значением («Age groupAdult»). Подписи
 * источника — английские, значения остаются на языке оригинала: их
 * переводит отдельная стадия.
 *
 * Неизвестные подписи пропускаются: молча превращать «что угодно» в
 * характеристику нельзя.
 */

interface LabelRule {
  /** Подпись источника как она приходит. */
  label: string;
  /** Поле характеристики сайта. */
  field: string;
}

/** Таблица подписей источников → поля характеристик сайта. */
const LABEL_RULES: LabelRule[] = [
  { label: "Country/Region of origin", field: "countryOfOrigin" },
  { label: "Country of origin", field: "countryOfOrigin" },
  { label: "Material type", field: "material" },
  { label: "Number of pieces", field: "pieces" },
  { label: "Number of items", field: "pieces" },
  { label: "Date first available", field: "releaseYear" },
  { label: "Recommended age", field: "ageMaxYears" },
  { label: "Batteries required", field: "batteriesRequired" },
  { label: "Choking hazard", field: "chokingHazard" },
  { label: "Hair color", field: "hairColor" },
  { label: "Hair length", field: "hairLength" },
  { label: "Hair style", field: "hairType" },
  { label: "Hair type", field: "hairType" },
  { label: "Eye color", field: "eyeColor" },
  { label: "Skin tone", field: "skinTone" },
  { label: "Battery type", field: "batteryType" },
  { label: "Joint type", field: "articulation" },
  { label: "Doll type", field: "dollType" },
  { label: "Type of doll", field: "dollType" },
  { label: "Doll name", field: "character" },
  { label: "Articulation", field: "articulation" },
  { label: "Character", field: "character" },
  { label: "Subject Character", field: "character" },
  { label: "Collection", field: "productLine" },
  { label: "Release date", field: "releaseYear" },
  { label: "Release year", field: "releaseYear" },
  { label: "Age group", field: "ageGroups" },
  { label: "Age range", field: "ageMaxYears" },
  { label: "Material", field: "material" },
  { label: "Fabric", field: "material" },
  { label: "Series", field: "productLine" },
  { label: "Theme", field: "theme" },
  { label: "Packaging", field: "packaging" },
  { label: "Activity", field: "activity" },
  { label: "Playset", field: "activity" },
  { label: "Warranty", field: "warranty" },
  { label: "License", field: "license" },
  { label: "Franchise", field: "license" },
  { label: "Pieces", field: "pieces" },
  { label: "Age", field: "ageMaxYears" },
];

/** Поле по нормализованной подписи (регистр и разделители не важны). */
const FIELD_BY_LABEL = new Map<string, string>(
  LABEL_RULES.map((rule) => [normalizeLabel(rule.label), rule.field]),
);

/** Правила для склеенных строк: самая длинная подпись проверяется первой. */
const RULES_BY_LENGTH = [...LABEL_RULES].sort(
  (a, b) => b.label.length - a.label.length,
);

/** Amazon: пары «подпись → значение». */
export function extractSpecsFromPairs(pairs: unknown): Record<string, unknown> {
  if (!Array.isArray(pairs)) return {};

  const raw: Record<string, unknown> = {};

  for (const pair of pairs) {
    if (!isRecord(pair)) continue;

    const label = pickValue(pair, ["name", "label"]);
    const value = pickValue(pair, ["value"]);
    if (typeof label !== "string" || value === undefined || value === null) continue;

    // Габариты и вес: «3"L x 7"W x 12.6"H», «3.25 x 8 x 13 inches»,
    // «12.32 ounces» — разбираются отдельно, до таблицы подписей.
    const measurable = parseMeasurablePair(label, value);
    if (measurable) {
      Object.assign(raw, measurable);
      continue;
    }

    const field = FIELD_BY_LABEL.get(normalizeLabel(label));
    if (!field) continue;

    putValue(raw, field, value);
  }

  return normalizeSpecs(raw);
}

/** Walmart: строки, где подпись склеена со значением («Age groupAdult»). */
/**
 * Габариты и вес из пары источника. Порядок Amazon «L x W x H»:
 * длина → глубина карточки, ширина → ширина, высота → высота.
 * Метрику из имперских единиц считает сайт, поэтому при дюймах/фунтах
 * заполняются только имперские поля.
 */
function parseMeasurablePair(
  label: string,
  value: unknown,
): Record<string, unknown> | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  const lowerLabel = label.trim().toLowerCase();

  if (lowerLabel.includes("dimension")) {
    const dimensions = parseDimensions(text);
    return dimensions ? { dimensions } : null;
  }

  if (lowerLabel.includes("weight")) {
    return parseWeight(text);
  }

  return null;
}

function parseDimensions(text: string): Record<string, number> | null {
  const numbers = [...text.matchAll(/(\d+(?:[.,]\d+)?)/g)].map((match) =>
    Number(match[1].replace(",", ".")),
  );
  if (numbers.length < 3 || numbers.some((value) => !Number.isFinite(value))) return null;

  const [length, width, height] = numbers;
  const isCm = /cm|сантиметр/i.test(text) && !/inch|"/i.test(text);

  return isCm
    ? { depthCm: length, widthCm: width, heightCm: height }
    : { depthIn: length, widthIn: width, heightIn: height };
}

function parseWeight(text: string): Record<string, number> | null {
  const match = /(\d+(?:[.,]\d+)?)\s*(ounces?|oz|pounds?|lbs?|kilograms?|kg)/i.exec(text);
  if (!match) return null;

  const value = Number(match[1].replace(",", "."));
  if (!Number.isFinite(value) || value < 0) return null;

  const unit = match[2].toLowerCase();
  if (unit.startsWith("oz") || unit.startsWith("ounce")) return { weightOz: value };
  if (unit.startsWith("lb") || unit.startsWith("pound")) return { weightLb: value };
  return { weightKg: value };
}

export function extractSpecsFromFeatures(features: unknown): Record<string, unknown> {
  if (!Array.isArray(features)) return {};

  const raw: Record<string, unknown> = {};

  for (const feature of features) {
    if (typeof feature !== "string") continue;

    const text = feature.trim();
    if (!text) continue;

    const rule = findPrefixRule(text);
    if (!rule) continue;

    const value = text.slice(rule.label.length).replace(/^[\s:;,.\-/]+/, "").trim();
    if (!value) continue;

    putValue(raw, rule.field, value);
  }

  return normalizeSpecs(raw);
}

/** Правило, подпись которого начинает строку (самая длинная — первой). */
function findPrefixRule(text: string): LabelRule | undefined {
  const lower = text.toLowerCase();

  return RULES_BY_LENGTH.find((rule) => lower.startsWith(rule.label.toLowerCase()));
}

/**
 * Кладёт значение в накопленные характеристики: списочные поля собирают
 * несколько значений, обычные — берут первое непустое.
 */
function putValue(
  raw: Record<string, unknown>,
  field: string,
  value: unknown,
): void {
  const isList = SPEC_FIELDS[field]?.type === "list";
  const current = raw[field];

  if (!isList) {
    if (current === undefined && !isEmptyValue(value)) raw[field] = value;
    return;
  }

  if (isEmptyValue(value)) return;

  const list = Array.isArray(current) ? current : current === undefined ? [] : [current];
  if (!list.includes(value)) list.push(value);
  raw[field] = list;
}

/** Пустое значение не занимает место поля. */
function isEmptyValue(value: unknown): boolean {
  return typeof value === "string" && value.trim() === "";
}

/** Значение поля по одному из ключей (регистр ключа не важен). */
function pickValue(record: Record<string, unknown>, keys: string[]): unknown {
  for (const [key, value] of Object.entries(record)) {
    if (keys.includes(key.trim().toLowerCase())) return value;
  }

  return undefined;
}

/** Подпись без регистра и разделителей: «Material type» → «materialtype». */
function normalizeLabel(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
