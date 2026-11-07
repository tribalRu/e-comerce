// Общая валидация полей коллекции для POST /api/collections и
// PUT /api/collections[/id]. Не является route handler (файлы с префиксом "_"
// исключены из роутинга).

/** Допустимый slug коллекции: строчные латиница/цифры группами через дефис */
export const COLLECTION_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type NameResult = { ok: true; name: string } | { ok: false; error: string };

/** name: строка, непустая после trim, до 60 символов */
export function validateCollectionName(raw: unknown): NameResult {
  if (typeof raw !== "string") {
    return { ok: false, error: "Название коллекции должно быть строкой" };
  }
  const name = raw.trim();
  if (name.length === 0) {
    return { ok: false, error: "Название коллекции не может быть пустым" };
  }
  if (name.length > 60) {
    return { ok: false, error: "Название коллекции не длиннее 60 символов" };
  }
  return { ok: true, name };
}

export type SlugResult = { ok: true; slug: string } | { ok: false; error: string };

/** slug: строка, непустая после trim, до 60 символов, только a-z0-9 и дефисы */
export function validateCollectionSlug(raw: unknown): SlugResult {
  if (typeof raw !== "string") {
    return { ok: false, error: "Адрес коллекции должен быть строкой" };
  }
  const slug = raw.trim().toLowerCase();
  if (slug.length === 0) {
    return { ok: false, error: "Адрес коллекции не может быть пустым" };
  }
  if (slug.length > 60) {
    return { ok: false, error: "Адрес коллекции не длиннее 60 символов" };
  }
  if (!COLLECTION_SLUG_PATTERN.test(slug)) {
    return {
      ok: false,
      error: "Адрес коллекции: только строчные латинские буквы, цифры и дефисы — например, zimyayaya-skazka",
    };
  }
  return { ok: true, slug };
}

export type SortResult = { ok: true; sort: number } | { ok: false; error: string };

/** sort: целое число 0..999 */
export function validateCollectionSort(raw: unknown): SortResult {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0 || raw > 999) {
    return { ok: false, error: "Порядок коллекции должен быть целым числом от 0 до 999" };
  }
  return { ok: true, sort: raw };
}
