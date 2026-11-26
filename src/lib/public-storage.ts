/**
 * Публичное хранилище импортированных изображений.
 *
 * В dev importer складывает файлы в public/images/uploads — сайт видит их
 * по локальным путям `/images/uploads/<sha256>.webp`. В prod файлы лежат в
 * S3/MinIO, и importer отдаёт абсолютные URL вида
 * `https://<endpoint>/<bucket>/<sha256>.webp`.
 *
 * Базовый адрес публичного хранилища задаётся переменной окружения
 * `PUBLIC_STORAGE_URL` (для S3 это `<S3_PUBLIC_URL>/<S3_BUCKET>` — ровно тот
 * префикс, который собирает importer). Если переменная не задана, сайт
 * принимает только локальные пути.
 *
 * Сайт никогда не скачивает эти файлы сам: локальные отдаёт Next.js из
 * public/, внешние — nginx/CDN. Поэтому проверка существования файла
 * выполняется только для локальных путей.
 */

/** Переменная окружения с базовым публичным URL хранилища. */
export const PUBLIC_STORAGE_ENV = "PUBLIC_STORAGE_URL";

/** Базовый публичный URL хранилища без завершающего слэша; null — не задан. */
export function publicStorageBase(): string | null {
  const value = process.env[PUBLIC_STORAGE_ENV]?.trim();
  if (!value) return null;

  return value.replace(/\/+$/, "");
}

/** URL принадлежит публичному хранилищу (абсолютный, под базовым адресом). */
export function isPublicStorageUrl(url: string): boolean {
  const base = publicStorageBase();
  if (!base) return false;

  return url.startsWith(`${base}/`);
}

/**
 * Ожидаемый URL импортированного изображения по его sha256.
 *
 * Локальное хранилище — `/images/uploads/<sha256>.webp`, публичное —
 * `<PUBLIC_STORAGE_URL>/<sha256>.webp`.
 */
export function importedImageUrl(sha256: string): string {
  const base = publicStorageBase();

  return base ? `${base}/${sha256}.webp` : `/images/uploads/${sha256}.webp`;
}

/**
 * Проверка URL импортированного изображения: совпадает с ожидаемым для
 * своего sha256 (локальный путь или публичное хранилище).
 */
export function isImportedImageUrl(url: string, sha256: string): boolean {
  if (url === `/images/uploads/${sha256}.webp`) return true;

  const base = publicStorageBase();

  return base ? url === `${base}/${sha256}.webp` : false;
}
