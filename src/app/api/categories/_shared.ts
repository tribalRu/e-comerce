// Общая валидация полей категории для POST /api/categories и
// PUT /api/categories[/id]. Не является route handler (файлы с префиксом "_"
// исключены из роутинга).

import { stat } from "node:fs/promises";
import path from "node:path";
import { publicDir } from "@/lib/public-dir";

/** Допустимый slug категории: строчные латиница/цифры группами через дефис */
export const CATEGORY_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type NameResult = { ok: true; name: string } | { ok: false; error: string };

/** name: строка, непустая после trim, до 60 символов */
export function validateCategoryName(raw: unknown): NameResult {
  if (typeof raw !== "string") {
    return { ok: false, error: "Название категории должно быть строкой" };
  }
  const name = raw.trim();
  if (name.length === 0) {
    return { ok: false, error: "Название категории не может быть пустым" };
  }
  if (name.length > 60) {
    return { ok: false, error: "Название категории не длиннее 60 символов" };
  }
  return { ok: true, name };
}

export type SlugResult = { ok: true; slug: string } | { ok: false; error: string };

/** slug: строка, непустая после trim, до 60 символов, только a-z0-9 и дефисы */
export function validateCategorySlug(raw: unknown): SlugResult {
  if (typeof raw !== "string") {
    return { ok: false, error: "Адрес категории должен быть строкой" };
  }
  const slug = raw.trim().toLowerCase();
  if (slug.length === 0) {
    return { ok: false, error: "Адрес категории не может быть пустым" };
  }
  if (slug.length > 60) {
    return { ok: false, error: "Адрес категории не длиннее 60 символов" };
  }
  if (!CATEGORY_SLUG_PATTERN.test(slug)) {
    return {
      ok: false,
      error: "Адрес категории: только строчные латинские буквы, цифры и дефисы — например, kollektsionnye",
    };
  }
  return { ok: true, slug };
}

export type SortResult = { ok: true; sort: number } | { ok: false; error: string };

/** sort: целое число 0..999 */
export function validateCategorySort(raw: unknown): SortResult {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0 || raw > 999) {
    return { ok: false, error: "Порядок категории должен быть целым числом от 0 до 999" };
  }
  return { ok: true, sort: raw };
}

export type ImageResult = { ok: true; image: string } | { ok: false; error: string };

/**
 * Картинка категории: "" (заглушка на витрине) или /images/uploads/<файл> |
 * /images/categories/<файл>; файл обязан существовать в public-каталоге.
 */
export async function validateCategoryImage(raw: unknown): Promise<ImageResult> {
  if (typeof raw !== "string") {
    return { ok: false, error: "Картинка категории должна быть строкой" };
  }
  const image = raw.trim();
  if (image === "") return { ok: true, image };

  const match = /^\/images\/(uploads|categories)\/([A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(image);
  if (!match) {
    return {
      ok: false,
      error: "Картинка категории: /images/uploads/<файл> или /images/categories/<файл>",
    };
  }
  try {
    const info = await stat(path.join(publicDir(), image.slice(1)));
    if (!info.isFile()) throw new Error("not a file");
  } catch {
    return { ok: false, error: "Файл картинки категории не найден" };
  }
  return { ok: true, image };
}

/** showOnHome: только boolean (показ плитки категории на главной) */
export function validateCategoryShowOnHome(
  raw: unknown,
): { ok: true; value: boolean } | { ok: false; error: string } {
  if (typeof raw !== "boolean") {
    return { ok: false, error: "Показ на главной должен быть true или false" };
  }
  return { ok: true, value: raw };
}
