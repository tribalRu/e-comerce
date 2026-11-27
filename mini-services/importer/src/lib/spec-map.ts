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

/**
 * Сопоставляет EN-значение с RU-словарём:
 *  1) значение уже есть в словаре (админ ввёл его сам) → как есть;
 *  2) встроенный алиас → значение словаря;
 *  3) иначе null + needsReview (остаток уходит в LLM или админу).
 */
export function mapSpecValue(field: string, value: string): MappedSpecValue {
  const trimmed = value.trim();
  if (trimmed === "") return { value: null, needsReview: false };

  const normalized = normalizeSpecValue(trimmed);

  // 1. Значение уже есть в словаре (в т.ч. RU-вариант от админа)
  if (DICTIONARY_BY_RU.get(normalized)) {
    const rows = DICTIONARY_BY_RU.get(normalized)!;
    const exact = rows.find((row) => row.field === field) ?? rows[0];
    return { value: exact.value, needsReview: false };
  }

  // 2. Встроенный алиас → RU-значение; принимаем, только если оно есть в
  //    словаре этого поля (словарь может быть заужен админом)
  const aliasRu = ALIAS_TO_RU[normalized];
  if (aliasRu !== undefined) {
    const rows = DICTIONARY_BY_RU.get(normalizeSpecValue(aliasRu));
    if (rows?.some((row) => row.field === field)) {
      return { value: aliasRu, needsReview: false };
    }
  }

  // 3. Не сопоставлено
  return { value: null, needsReview: true };
}

/**
 * Маппит весь набор сырых характеристик. Возвращает RU-словарь значений,
 * список непокрытых значений (для LLM) и флаг «есть значения на проверку».
 */
export interface SpecMappingResult {
  /** field → RU-значение (только сопоставленные) */
  mapped: Record<string, string>;
  /** field → исходное EN-значение (не сопоставлено; вход LLM) */
  unmatched: Record<string, string>;
}

export function mapSpecs(raw: Record<string, unknown>): SpecMappingResult {
  const mapped: Record<string, string> = {};
  const unmatched: Record<string, string> = {};

  for (const [field, rawValue] of Object.entries(raw)) {
    if (typeof rawValue !== "string") continue;
    const trimmed = rawValue.trim();
    if (trimmed === "") continue;

    const result = mapSpecValue(field, trimmed);
    if (result.value !== null) {
      mapped[field] = result.value;
    } else {
      unmatched[field] = trimmed;
    }
  }

  return { mapped, unmatched };
}
