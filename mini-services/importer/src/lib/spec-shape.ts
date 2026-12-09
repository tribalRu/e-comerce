/**
 * Форма характеристик товара — зеркало сайта (`parseSpecsInput`,
 * `src/app/api/products/_shared.ts`).
 *
 * Сайт отвергает неверные типы и лишние длины (400), а importer не должен
 * падать из-за одной строки источника: нормализатор приводит значение к
 * допустимой форме или отбрасывает его.
 *
 * При изменении контракта сайта правится этот файл.
 */

export interface SpecFieldMeta {
  type: "string" | "list" | "number" | "bool" | "dimensions";
  /** Максимум символов: для списка — на один элемент. */
  maxLength?: number;
  /** Максимум элементов списка. */
  maxItems?: number;
  min?: number;
  max?: number;
  /** Только целые числа (как на сайте). */
  integer?: boolean;
  /**
   * Из диапазона берётся верхняя граница («3-5 years» → 5). Поле `ageMaxYears`
   * на сайте — это «до N лет», а не «от N».
   */
  pickMax?: boolean;
  /** Подсказка для промпта LLM: что извлекать в это поле. */
  hint: string;
}

export const SPEC_FIELDS: Record<string, SpecFieldMeta> = {
  dollType: {
    type: "string",
    maxLength: 80,
    hint: "тип куклы (например, кукла моды, фигурка, набор)",
  },
  productLine: {
    type: "string",
    maxLength: 80,
    hint: "линейка или серия бренда (например, Barbie Dreamtop)",
  },
  license: {
    type: "string",
    maxLength: 80,
    hint: "лицензия или франшиза (например, Disney, Barbie)",
  },
  character: {
    type: "string",
    maxLength: 80,
    hint: "имя персонажа (например, Dream Ella)",
  },
  characterGroup: {
    type: "string",
    maxLength: 80,
    hint: "группа персонажей (например, Barbie, Monster High)",
  },
  material: {
    type: "string",
    maxLength: 80,
    hint: "материал куклы и одежды (например, винил, пластик, ткань)",
  },
  hairColor: {
    type: "string",
    maxLength: 60,
    hint: "цвет волос (например, блонд, брюнет)",
  },
  hairLength: {
    type: "string",
    maxLength: 60,
    hint: "длина волос (например, длинные, короткие)",
  },
  hairType: {
    type: "string",
    maxLength: 60,
    hint: "укладка или тип волос (например, кудри, прямые, рыжие)",
  },
  eyeColor: {
    type: "string",
    maxLength: 60,
    hint: "цвет глаз (например, карие, голубые)",
  },
  skinTone: {
    type: "string",
    maxLength: 60,
    hint: "тон кожи (например, светлый, смуглый)",
  },
  articulation: {
    type: "string",
    maxLength: 120,
    hint: "подвижность куклы (например, шарниры, без артикуляции)",
  },
  batteryType: {
    type: "string",
    maxLength: 60,
    hint: "тип батареек (например, AA, LR6, AG13)",
  },
  countryOfOrigin: {
    type: "string",
    maxLength: 60,
    hint: "страна производства (например, Китай, США)",
  },
  series: {
    type: "string",
    maxLength: 80,
    hint: "название серии (например, Dreamtop, Color & Style)",
  },
  activity: {
    type: "string",
    maxLength: 80,
    hint: "чем занимается или во что играет кукла (например, готовка)",
  },
  packaging: {
    type: "string",
    maxLength: 120,
    hint: "упаковка и комплектация",
  },
  warranty: {
    type: "string",
    maxLength: 120,
    hint: "гарантия производителя",
  },
  theme: {
    type: "list",
    maxItems: 10,
    maxLength: 60,
    hint: "темы и категории товара (например, мода, принцессы)",
  },
  ageGroups: {
    type: "list",
    maxItems: 6,
    maxLength: 40,
    hint: "возрастные группы (например, 3-4 года, 4+)",
  },
  occasion: {
    type: "list",
    maxItems: 8,
    maxLength: 60,
    hint: "поводы (например, день рождения, Новый год)",
  },
  highlights: {
    type: "list",
    maxItems: 12,
    maxLength: 300,
    hint: "особенности товара коротким списком",
  },
  chokingHazard: {
    type: "bool",
    hint: "есть ли опасность удушь из-за мелких деталей",
  },
  batteriesRequired: {
    type: "bool",
    hint: "нужны ли батарейки для работы",
  },
  collectible: {
    type: "bool",
    hint: "является ли коллекционной фигуркой",
  },
  ageMaxYears: {
    type: "number",
    min: 0,
    max: 21,
    integer: true,
    pickMax: true,
    hint: "максимальный возраст ребёнка, лет",
  },
  pieces: {
    type: "number",
    min: 0,
    max: 100_000,
    integer: true,
    hint: "количество предметов в комплекте",
  },
  releaseYear: {
    type: "number",
    min: 1900,
    max: 2100,
    integer: true,
    hint: "год выпуска товара",
  },
  // Габариты и вес: имперские единицы из источника, метрику считает сайт.
  dimensions: {
    type: "dimensions",
    hint: "габариты упаковки: высота, ширина, глубина (дюймы/см)",
  },
  weightLb: {
    type: "number",
    min: 0,
    max: 10_000,
    hint: "вес, фунты",
  },
  weightOz: {
    type: "number",
    min: 0,
    max: 10_000,
    hint: "вес, унции",
  },
  weightKg: {
    type: "number",
    min: 0,
    max: 10_000,
    hint: "вес, килограммы",
  },
  editionSize: {
    type: "number",
    min: 0,
    max: 1_000_000,
    integer: true,
    hint: "тираж (ограниченный выпуск)",
  },
  hairMaterial: {
    type: "string",
    maxLength: 60,
    hint: "материал волос (например, Saran, Nylon)",
  },
  eyelashes: {
    type: "string",
    maxLength: 80,
    hint: "ресницы (вклеенные, вросшие, нарисованные)",
  },
  sculpt: {
    type: "string",
    maxLength: 80,
    hint: "скульпт (код молда лица)",
  },
  bodyType: {
    type: "string",
    maxLength: 120,
    hint: "тип тела (например, GlamFlex body Ver 01)",
  },
  fashion: {
    type: "string",
    maxLength: 300,
    hint: "аутфит (одежда куклы)",
  },
  accessories: {
    type: "string",
    maxLength: 300,
    hint: "аксессуары (обувь, сумка, украшения)",
  },
};

/** Известное поле характеристик сайта. */
export function isSpecField(key: string): boolean {
  return Object.hasOwn(SPEC_FIELDS, key);
}

const TRUE_VALUES = new Set(["yes", "true", "да", "1", "y"]);
const FALSE_VALUES = new Set(["no", "false", "нет", "0", "n"]);

/**
 * Приводит произвольный объект к форме характеристик сайта.
 *
 * Неизвестные ключи, пустые значения и значения вне диапазонов отбрасываются;
 * слишком длинные строки обрезаются по лимиту поля, строка в списковом поле
 * превращается в массив из одного элемента.
 */
export function normalizeSpecs(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw)) return {};

  const result: Record<string, unknown> = {};

  for (const [key, meta] of Object.entries(SPEC_FIELDS)) {
    const value = raw[key];
    if (value === undefined || value === null) continue;

    if (meta.type === "string") {
      const text = normalizeString(value, meta.maxLength);
      if (text !== undefined) result[key] = text;
      continue;
    }

    if (meta.type === "list") {
      const list = normalizeList(value, meta);
      if (list !== undefined) result[key] = list;
      continue;
    }

    if (meta.type === "number") {
      const number = normalizeNumber(value, meta);
      if (number !== undefined) result[key] = number;
      continue;
    }

    if (meta.type === "dimensions") {
      const dimensions = normalizeDimensions(value);
      if (dimensions !== undefined) result[key] = dimensions;
      continue;
    }

    const bool = normalizeBool(value);
    if (bool !== undefined) result[key] = bool;
  }

  return result;
}

/** Вложенные габариты: только числовые неотрицательные значения известных полей. */
function normalizeDimensions(value: unknown): Record<string, number> | undefined {
  if (!isRecord(value)) return undefined;

  const result: Record<string, number> = {};
  for (const key of ["heightIn", "widthIn", "depthIn", "heightCm", "widthCm", "depthCm"]) {
    const raw = value[key];
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 10_000) continue;
    result[key] = raw;
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

function normalizeString(value: unknown, maxLength?: number): string | undefined {
  if (typeof value !== "string") return undefined;

  const trimmed = value.trim();
  if (!trimmed) return undefined;

  return maxLength === undefined ? trimmed : trimmed.slice(0, maxLength);
}

function normalizeList(value: unknown, meta: SpecFieldMeta): string[] | undefined {
  const raw = typeof value === "string" ? [value] : Array.isArray(value) ? value : [];
  const list: string[] = [];

  for (const element of raw) {
    const text = normalizeString(element, meta.maxLength);
    if (text !== undefined) list.push(text);
  }

  if (list.length === 0) return undefined;

  return meta.maxItems === undefined ? list : list.slice(0, meta.maxItems);
}

function normalizeNumber(value: unknown, meta: SpecFieldMeta): number | undefined {
  const min = meta.min ?? Number.NEGATIVE_INFINITY;
  const max = meta.max ?? Number.POSITIVE_INFINITY;

  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < min || value > max) return undefined;
    if (meta.integer && !Number.isInteger(value)) return undefined;
    return value;
  }

  if (typeof value !== "string") return undefined;

  // Целые из диапазона: для `ageMaxYears` — верхняя граница («3-5 years» → 5),
  // для остальных — первая («September 12, 2023» → 2023).
  const numbers: number[] = [];
  for (const candidate of value.match(/\d+/g) ?? []) {
    const number = Number(candidate);
    if (number < min || number > max) continue;
    if (meta.integer && !Number.isInteger(number)) continue;
    numbers.push(number);
  }

  if (numbers.length === 0) return undefined;

  return meta.pickMax ? numbers[numbers.length - 1] : numbers[0];
}

function normalizeBool(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return undefined;

  const normalized = value.trim().toLowerCase();
  if (TRUE_VALUES.has(normalized)) return true;
  if (FALSE_VALUES.has(normalized)) return false;

  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
