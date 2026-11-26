// Транслитерация кириллицы (RU → EN) и генерация поисковых терминов.
//
// Один источник правил для slug (`slugifyName`) и поискового индекса
// (`buildSearchTerms`): оба строятся из одинаковой таблицы соответствий.
// EN → RU обратная транслитерация неоднозначна и для поиска не нужна:
// английские варианты берутся из оригинальных полей (brandOriginal,
// sourceName), которые фиксируются при импорте.

/** Кириллица → латиница (таблица прежнего slugifyName) */
export const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i",
  й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t",
  у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "",
  э: "e", ю: "yu", я: "ya",
};

/** slug из названия: транслитерация → нижний регистр → не-буквоцифры в "-",
 *  повторы "-" схлопываются, края обрезаются; пустой результат → "tovar" */
export function slugifyName(name: string): string {
  const slug = transliterateRuToEn(name)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "tovar";
}

/** Кириллица → латиница в нижнем регистре; остальной текст — как есть. */
export function transliterateRuToEn(text: string): string {
  return text
    .toLowerCase()
    .split("")
    .map((char) => (TRANSLIT[char] !== undefined ? TRANSLIT[char] : char))
    .join("");
}

const MAX_TERM_LENGTH = 80;
const MAX_TERMS = 120;

/**
 * Нормализует текст в поисковый термин: нижний регистр, «ё» → «е»,
 * знаки препинания → пробелы, схлопывание пробелов. Пустой → null.
 */
function toTerm(text: string): string | null {
  const normalized = text
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9]+/gi, " ")
    .trim()
    .replace(/\s+/g, " ");
  if (normalized === "") return null;
  return normalized.slice(0, MAX_TERM_LENGTH);
}

export interface SearchTermsInput {
  /** Витринное название (RU после перевода, EN до него) */
  name?: string | null;
  /** Оригинальное название источника (EN) */
  sourceName?: string | null;
  /** Витринный бренд (RU после перевода) */
  brand?: string | null;
  /** Бренд в написании источника (EN) */
  brandOriginal?: string | null;
  /** Персонаж / линейка из характеристик (любой язык) */
  character?: string | null;
  productLine?: string | null;
}

/**
 * Строит JSON-массив поисковых терминов для расширенного поиска.
 *
 * Для кириллических значений добавляет латинскую транслитерацию, поэтому
 * «Барби» находится и по «barbi», а «Barbie» — по «barbie» из brandOriginal.
 * Результат детерминирован: одинаковый вход → одинаковая строка.
 */
export function buildSearchTerms(input: SearchTermsInput): string {
  const terms = new Set<string>();

  const add = (value: string | null | undefined): void => {
    if (typeof value !== "string") return;
    const term = toTerm(value);
    if (term === null) return;
    terms.add(term);
    if (/[а-я]/.test(term)) {
      const translit = toTerm(transliterateRuToEn(term));
      if (translit !== null) terms.add(translit);
    }
  };

  add(input.name);
  add(input.sourceName);
  add(input.brand);
  add(input.brandOriginal);
  add(input.character);
  add(input.productLine);

  return JSON.stringify([...terms].slice(0, MAX_TERMS));
}
