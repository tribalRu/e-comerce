/**
 * Шаблон перевода с защитой имён (этап 9).
 *
 * Детерминированная пре/пост-обработка вокруг LLM:
 *  1) protect: бренды (EN/RU/алиасы из реестра), имена персонажей и линеек,
 *     коды (ASIN/UPC/SKU) и числа с единицами заменяются плейсхолдерами
 *     ⟦1⟧…⟦N⟧ — модель физически не может их перевести или исказить;
 *  2) restore: плейсхолдеры возвращаются на места 1:1;
 *  3) validate: доля кириллицы в RU-полях, лимиты длин, словарные значения.
 */

import { resolveBrand } from "../brands";
import { ScraperError } from "../scrapers/base";

export const TEMPLATE_VERSION = 3;

const MAX_NAME_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 2000;

export interface ProtectedText {
  /** Текст с плейсхолдерами — уходит в промпт */
  protected: string;
  /** Плейсхолдер → исходный фрагмент */
  mapping: Map<string, string>;
}

/**
 * Заменяет защищаемые фрагменты плейсхолдерами. Первыми защищаются более
 * длинные значения (чтобы «Barbie Dreamhouse» не разбился на «Barbie»+ остаток).
 */
export function protectText(text: string, protectedPhrases: string[]): ProtectedText {
  const mapping = new Map<string, string>();
  let result = text;

  const phrases = [...new Set(protectedPhrases.map((phrase) => phrase.trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length);

  for (const phrase of phrases) {
    if (!result.includes(phrase)) continue;
    const placeholder = `⟦${mapping.size + 1}⟧`;
    mapping.set(placeholder, phrase);
    result = result.split(phrase).join(placeholder);
  }

  return { protected: result, mapping };
}

/** Возвращает плейсхолдеры на места; неизвестные/лишние плейсхолдеры удаляются. */
export function restoreText(text: string, mapping: Map<string, string>): string {
  let result = text;
  for (const [placeholder, phrase] of mapping) {
    result = result.split(placeholder).join(phrase);
  }
  // Модель могла испортить плейсхолдер — вычищаем остатки
  return result.replace(/⟦\d*⟧/g, "").replace(/\s{2,}/g, " ").trim();
}

/**
 * Защищаемые фразы для товара: бренд (все написания), коды площадок
 * (ASIN/UPC/SKU — по регуляркам), значения character/productLine из specs.
 */
export function collectProtectedPhrases(input: {
  brand?: string | null;
  specs?: Record<string, unknown> | null;
}): string[] {
  const phrases: string[] = [];

  if (input.brand) {
    const resolved = resolveBrand(input.brand);
    phrases.push(resolved.en, ...[input.brand]);
  }

  for (const key of ["character", "productLine", "license"]) {
    const value = input.specs?.[key];
    if (typeof value === "string" && value.trim() !== "") phrases.push(value.trim());
  }

  return phrases;
}

/**
 * Коды (ASIN/UPC/SKU/числа с единицами) защищаются регулярками в момент
 * построения промпта: они не входят в collectProtectedPhrases.
 */
export function protectCodes(text: string): ProtectedText {
  const patterns = [
    /\b[A-Z0-9]{10}\b/g, // ASIN
    /\b\d{8,14}\b/g, // UPC/EAN
    /\b\d+(?:[.,]\d+)?\s?(?:inch|inches|"|см|mm|cm|oz|lb|fl oz)\b/gi,
    /\b\d{4}\b/g, // годы и TCIN-подобные числа
  ];

  const mapping = new Map<string, string>();
  let result = text;

  for (const pattern of patterns) {
    result = result.replace(pattern, (match) => {
      const placeholder = `⟦${mapping.size + 1}⟧`;
      mapping.set(placeholder, match);
      return placeholder;
    });
  }

  return { protected: result, mapping };
}

/**
 * Доля слов с кириллицей (0..1); для пустого текста — 0.
 *
 * Считаем по словам, а не по буквам: бренд остаётся латиницей по дизайну
 * («Кукла Barbie Dreamtop» — нормальный RU-товар), поэтому смешанный текст
 * проходит, а полностью английский — отбрасывается.
 */
export function cyrillicRatio(text: string): number {
  const words = text.split(/[^\p{L}\p{N}]+/u).filter((word) => /\p{L}/u.test(word));
  if (words.length === 0) return 0;
  const cyrillicWords = words.filter((word) => /[\u0400-\u04FF]/.test(word));
  return cyrillicWords.length / words.length;
}

export interface TranslatedTexts {
  nameRu: string;
  descriptionRu: string;
}

/**
 * Валидирует и восстанавливает тексты из ответа модели. Бросает
 * ValidationError-подобную ошибку (class ScraperError) при плохом ответе.
 */
export function validateTranslation(
  nameProtected: ProtectedText,
  descriptionProtected: ProtectedText | null,
  raw: { nameRu?: unknown; descriptionRu?: unknown },
): TranslatedTexts {
  if (typeof raw.nameRu !== "string" || raw.nameRu.trim() === "") {
    throw new ScraperError("Перевод: пустое nameRu в ответе модели");
  }

  const nameRu = restoreText(raw.nameRu, nameProtected.mapping);
  if (nameRu.length > MAX_NAME_LENGTH) {
    throw new ScraperError(`Перевод: nameRu длиннее ${MAX_NAME_LENGTH} символов`);
  }
  // Доля кириллицы — по словам модели: бренд и линейка (плейсхолдеры) по
  // замыслу остаются латиницей и не должны отклонять русский перевод.
  if (cyrillicRatio(raw.nameRu) < 0.3) {
    throw new ScraperError("Перевод: nameRu не похож на русский текст");
  }

  let descriptionRu = "";
  if (descriptionProtected !== null && typeof raw.descriptionRu === "string") {
    descriptionRu = restoreText(raw.descriptionRu, descriptionProtected.mapping).slice(
      0,
      MAX_DESCRIPTION_LENGTH,
    );
    if (cyrillicRatio(raw.descriptionRu) < 0.3) {
      throw new ScraperError("Перевод: descriptionRu не похож на русский текст");
    }
  }

  return { nameRu, descriptionRu };
}
