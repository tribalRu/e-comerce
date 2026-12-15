// Общие правила отзывов: лимиты и разбор фото.

/** Сколько фото можно приложить к отзыву */
export const MAX_REVIEW_PHOTOS = 6;

/** Допустимый путь фото - только файл нашей загрузки, без внешних URL */
export const REVIEW_PHOTO_PATH =
  /^\/images\/uploads\/reviews\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** JSON-массив путей из поля photos; битые значения игнорируются. */
export function parseReviewPhotos(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}
