/**
 * Словарный маппинг EN-значений характеристик в RU-справочник (этап 9).
 *
 * Двухпроходная схема экономии LLM-вызовов:
 *  1) точное/алиасное сопоставление со значениями SpecOption (этот модуль,
 *     детерминированно, без LLM) — покрывает большинство повторяющихся
 *     значений («Blonde» → «Блонд», «Plastic» → «Пластик»);
 *  2) непокрытый остаток уходит в LLM (src/lib/translate), который обязан
 *     возвращать значения только из словаря либо пометить их на проверку.
 *
 * Источник словаря — GET /api/internal/catalog/spec-options (RU-значения).
 */

import { logger } from "./logger";
import { SPEC_FIELDS } from "./spec-shape";
import type { SpecOptionRow } from "./siteApi";

/** Результат сопоставления одного значения */
export interface MappedSpecValue {
  /** RU-значение из словаря; null — совпадение не найдено */
  value: string | null;
  /** true — значение не из словаря, админ должен проверить (или LLM предложил) */
  needsReview: boolean;
}

/** Нормализация значения для сравнения: регистр, пунктуация и пробелы. */
export const normalizeSpecValue = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[.,'’`!]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Встроенные EN→RU алиасы частых значений (верхний слой над словарём сайта) */
const ALIAS_TO_RU: Readonly<Record<string, string>> = {
  // hairColor
  blonde: "Блонд",
  "light brown": "Русые",
  "dark brown": "Брюнет",
  brunette: "Брюнет",
  redhead: "Рыжие",
  red: "Рыжие",
  black: "Чёрные",
  pink: "Розовые",
  multicolor: "Разноцветные",
  "multi-color": "Разноцветные",
  // hairLength
  short: "Короткие",
  medium: "Средние",
  long: "Длинные",
  "extra long": "Очень длинные",
  // hairType
  straight: "Прямые",
  wavy: "Волнистые",
  curly: "Кудрявые",
  bangs: "Прямые",
  // eyeColor
  blue: "Голубые",
  brown: "Карие",
  green: "Зелёные",
  grey: "Серые",
  gray: "Серые",
  amber: "Янтарные",
  purple: "Фиолетовые",
  // skinTone
  light: "Светлый",
  mediumtone: "Средний",
  dark: "Тёмный",
  tan: "Загорелый",
  // material
  plastic: "Пластик",
  textile: "Текстиль",
  fabric: "Текстиль",
  vinyl: "Винил",
  porcelain: "Фарфор",
  rubber: "Резина",
  "plastic, textile": "Пластик, текстиль",
  // dollType
  "fashion doll": "Кукла моды",
  "baby doll": "Кукла-малыш",
  "doll playset": "Игровой набор",
  "collectible doll": "Коллекционная кукла",
  "interactive doll": "Интерактивная кукла",
  // ageGroups
  preschool: "Дошкольники",
  "grade school": "Младшие школьники",
  teen: "Подростки",
  "adult collector": "Взрослые коллекционеры",
  // batteryType
  "2 x aaa batteries required": "2 × AAA (в комплекте)",
  "2 x aa batteries required": "2 × AA",
  "3 x lr44 button cell batteries included": "3 × LR44",
  "no batteries required": "Не требуются",
  "batteries required": "2 × AA",
  // countryOfOrigin
  china: "Китай",
  vietnam: "Вьетнам",
  indonesia: "Индонезия",
  malaysia: "Малайзия",
  thailand: "Таиланд",
  mexico: "Мексика",
};

/** Нормализованное RU-значение → оригинальное значение из словаря сайта */
const DICTIONARY_BY_RU = new Map<string, SpecOptionRow[]>();

/** Заполняет словарь значениями из ответа сайта (вызывать один раз на job). */
export function loadSpecDictionary(rows: SpecOptionRow[]): void {
  DICTIONARY_BY_RU.clear();
  for (const row of rows) {
    const key = normalizeSpecValue(row.value);
    const bucket = DICTIONARY_BY_RU.get(key);
    if (bucket) {
      bucket.push(row);
    } else {
      DICTIONARY_BY_RU.set(key, [row]);
    }
  }
}

/** Сбрасывает словарь (для тестов). */
export function resetSpecDictionary(): void {
  DICTIONARY_BY_RU.clear();
}

/** Ручной алиас EN→RU из БД importer'а (таблица SpecAlias). */
export interface SpecAliasRow {
  field: string;
  enValue: string;
  ruValue: string;
}

/** Ручные алиасы: «поле\0нормализованное EN-значение» → алиас. */
const MANUAL_ALIASES = new Map<string, SpecAliasRow>();

/** Заполняет ручные алиасы из БД importer'а (вызывать перед mapSpecs). */
export function loadSpecAliases(rows: SpecAliasRow[]): void {
  MANUAL_ALIASES.clear();
  for (const row of rows) {
    MANUAL_ALIASES.set(aliasKey(row.field, row.enValue), row);
  }
}

/** Сбрасывает ручные алиасы (для тестов). */
export function resetSpecAliases(): void {
  MANUAL_ALIASES.clear();
}

/** Ключ алиаса: поле + нормализованное EN-значение. */
function aliasKey(field: string, enValue: string): string {
  return `${field}\0${normalizeSpecValue(enValue)}`;
}

/**
 * Сопоставляет EN-значение с RU-словарём:
 *  1) ручной алиас из БД importer'а → значение словаря;
 *  2) значение уже есть в словаре (админ ввёл его сам) → как есть;
 *  3) встроенный алиас → значение словаря;
 *  4) иначе null + needsReview (остаток уходит в LLM или админу).
 */
export function mapSpecValue(field: string, value: string): MappedSpecValue {
  const trimmed = value.trim();
  if (trimmed === "") return { value: null, needsReview: false };

  const normalized = normalizeSpecValue(trimmed);

  // 1. Ручной алиас importer'а — приоритет над встроенным. Принимаем, только
  //    если его RU-значение есть в справочнике этого поля.
  const manual = MANUAL_ALIASES.get(aliasKey(field, normalized));
  if (manual !== undefined) {
    const manualRows = DICTIONARY_BY_RU.get(normalizeSpecValue(manual.ruValue));
    if (manualRows?.some((row) => row.field === field)) {
      return { value: manual.ruValue, needsReview: false };
    }
    logger.debug(
      { field, enValue: manual.enValue, ruValue: manual.ruValue },
      "Ручной алиас игнорирован: значения нет в справочнике поля",
    );
  }

  // 2. Значение уже есть в словаре (в т.ч. RU-вариант от админа)
  if (DICTIONARY_BY_RU.get(normalized)) {
    const rows = DICTIONARY_BY_RU.get(normalized)!;
    const exact = rows.find((row) => row.field === field) ?? rows[0];
    return { value: exact.value, needsReview: false };
  }

  // 3. Встроенный алиас → RU-значение; принимаем, только если оно есть в
  //    словаре этого поля (словарь может быть заужен админом)
  const aliasRu = ALIAS_TO_RU[normalized];
  if (aliasRu !== undefined) {
    const rows = DICTIONARY_BY_RU.get(normalizeSpecValue(aliasRu));
    if (rows?.some((row) => row.field === field)) {
      return { value: aliasRu, needsReview: false };
    }
  }

  // 4. Уже русское значение (повторный перевод карточки) — в LLM не идёт:
  //    модель только испортит его. Проверку по справочнику значение пройдёт
  //    позже, в validateSpecsOutput.
  if (cyrillicDominant(trimmed)) {
    return { value: trimmed, needsReview: true };
  }

  // 5. Не сопоставлено
  return { value: null, needsReview: true };
}

/** Не меньше половины букв значения — кириллица. */
function cyrillicDominant(value: string): boolean {
  const letters = value.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return false;

  const cyrillic = letters.filter((letter) => /[\u0400-\u04FF]/.test(letter));

  return cyrillic.length / letters.length >= 0.5;
}

/**
 * Маппит весь набор сырых характеристик. Возвращает RU-словарь значений,
 * список непокрытых значений (для LLM) и значения, которые переводить не
 * нужно (числа и булевы).
 */
export interface SpecMappingResult {
  /** field → RU-значение (только сопоставленные) */
  mapped: Record<string, string | string[]>;
  /** field → исходное EN-значение (не сопоставлено; вход LLM) */
  unmatched: Record<string, string | string[]>;
  /** field → число/булево: перевода не требует */
  passthrough: Record<string, number | boolean | Record<string, number>>;
}

export function mapSpecs(raw: Record<string, unknown>): SpecMappingResult {
  const mapped: Record<string, string | string[]> = {};
  const unmatched: Record<string, string | string[]> = {};
  const passthrough: Record<string, number | boolean | Record<string, number>> = {};

  for (const [field, rawValue] of Object.entries(raw)) {
    if (typeof rawValue === "number" || typeof rawValue === "boolean") {
      passthrough[field] = rawValue;
      continue;
    }

    // Габариты - вложенный объект чисел: перевод не нужен, переносим как есть.
    if (field === "dimensions" && typeof rawValue === "object" && rawValue !== null && !Array.isArray(rawValue)) {
      const dimensions: Record<string, number> = {};
      for (const [key, entry] of Object.entries(rawValue as Record<string, unknown>)) {
        if (typeof entry === "number" && Number.isFinite(entry)) dimensions[key] = entry;
      }
      if (Object.keys(dimensions).length > 0) passthrough[field] = dimensions;
      continue;
    }

    const values = (Array.isArray(rawValue) ? rawValue : [rawValue])
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.trim())
      .filter((value) => value !== "");
    if (values.length === 0) continue;

    const mappedValues: string[] = [];
    const unmatchedValues: string[] = [];
    for (const value of values) {
      const result = mapSpecValue(field, value);
      if (result.value !== null) {
        mappedValues.push(result.value);
      } else {
        unmatchedValues.push(value);
      }
    }

    if (SPEC_FIELDS[field]?.type === "list") {
      if (mappedValues.length > 0) mapped[field] = mappedValues;
      if (unmatchedValues.length > 0) unmatched[field] = unmatchedValues;
      continue;
    }

    // Обычное поле принимает одно значение: массив сюда не положить — сайт
    // такой контракт не принимает.
    if (mappedValues.length > 0) mapped[field] = mappedValues[0];
    else if (unmatchedValues.length > 0) unmatched[field] = unmatchedValues[0];
  }

  return { mapped, unmatched, passthrough };
}
