/**
 * Единая точка правды для витрины: покупателям показываем только опубликованные
 * товары (status = "published"). Импорт создаёт черновики (draft) — они видны
 * только в админке.
 *
 * Значение статуса задаётся здесь; остальные запросы используют PUBLISHED /
 * isPublished() / shouldIncludeDrafts(), чтобы не дублировать литерал.
 */

export const PUBLISHED = { status: "published" } as const;

/**
 * Фильтр для запросов по связям вида ProductCollection.product
 * (например, счётчик товаров коллекции).
 */
export const PUBLISHED_PRODUCT_LINK = { product: PUBLISHED } as const;

/** Проверка уже загруженной записи (корзина, заказ) без повторного запроса. */
export function isPublished(product: { status: string }): boolean {
  return product.status === PUBLISHED.status;
}

/**
 * Админка видит все статусы. Признак передаётся query-параметром
 * includeDrafts=1 к тем же эндпоинтам, что использует витрина, и действует
 * только при валидной админской cookie (см. isAdminRequest в admin-auth.ts).
 */
export const INCLUDE_DRAFTS_PARAM = "includeDrafts";

export function shouldIncludeDrafts(value: string | null): boolean {
  return value === "1" || value === "true";
}
