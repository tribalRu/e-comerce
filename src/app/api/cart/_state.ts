// Общая логика корзины для cart-эндпоинтов и оформления заказа.
// Контракты см. worklog.md (Task 2-b). Файл не является роутом (route.ts).

import { cookies } from "next/headers";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isPublished } from "@/lib/product-filters";

export const CART_COOKIE = "km_cart";
const THIRTY_DAYS_IN_SECONDS = 60 * 60 * 24 * 30; // maxAge cookie корзины

const productInclude = {
  category: { select: { id: true, slug: true, name: true } },
} satisfies Prisma.ProductInclude;

export type ProductWithCategory = Prisma.ProductGetPayload<{
  include: typeof productInclude;
}>;

/** Читает cartId из cookie km_cart (cookie НЕ создаёт). */
export async function readCartId(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(CART_COOKIE)?.value ?? null;
}

/** Ставит cookie km_cart: uuid, httpOnly, sameSite=lax, path=/, 30 дней. */
export async function writeCartCookie(cartId: string): Promise<void> {
  const jar = await cookies();
  jar.set(CART_COOKIE, cartId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: THIRTY_DAYS_IN_SECONDS,
  });
}

/**
 * Состояние корзины — форма ответа ВСЕХ cart-эндпоинтов:
 * { cartId: string|null, items: [{ id, quantity, withShipper, product }],
 *   count, subtotal, shipperSurcharge }
 * (items по createdAt asc; count = сумма количеств; withShipper действует только
 * у товара с шиппером; subtotal = сумма (price + надбавка за шиппер)*quantity;
 * shipperSurcharge = надбавка за единицу из настроек).
 * Неопубликованные товары в ответ не попадают и в суммы не входят; их строки
 * удаляются из корзины, чтобы позиция не застревала (её не видно в UI).
 */
export async function getCartState(cartId: string | null) {
  if (!cartId) {
    return { cartId: null, items: [], count: 0, subtotal: 0, shipperSurcharge: 0 };
  }
  // Надбавка за шиппер (₽ за единицу) — из настроек сайта; нет строки → 0.
  const settings = await db.siteSettings.findUnique({
    where: { id: 1 },
    select: { shipperSurcharge: true },
  });
  const shipperSurcharge = settings?.shipperSurcharge ?? 0;
  const cartItems = await db.cartItem.findMany({
    where: { cartId },
    orderBy: { createdAt: "asc" },
    include: { product: { include: productInclude } },
  });
  const availableItems = cartItems.filter((item) => isPublished(item.product));
  // Строки снятых с публикации товаров удаляем из корзины: иначе позиция скрыта
  // из ответа (её нельзя убрать через UI), а оформление заказа всегда даёт 409.
  const hiddenIds = cartItems
    .filter((item) => !isPublished(item.product))
    .map((item) => item.id);
  if (hiddenIds.length > 0) {
    await db.cartItem.deleteMany({ where: { id: { in: hiddenIds } } });
  }
  const items = availableItems.map((item) => ({
    id: item.id,
    quantity: item.quantity,
    // Признак шиппера мог быть снят у товара после добавления в корзину:
    // в ответе он действует только если товар по-прежнему предлагает шиппер.
    withShipper: item.withShipper && item.product.shipperAvailable,
    product: item.product,
  }));
  const count = availableItems.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce(
    (sum, item) =>
      sum +
      item.quantity *
        (item.product.price + (item.withShipper ? shipperSurcharge : 0)),
    0
  );
  return { cartId, items, count, subtotal, shipperSurcharge };
}

/**
 * Проверка выбора шиппера в PATCH: включить можно только у товара с шиппером.
 * Возвращает текст ошибки или null.
 */
export function validateWithShipper(
  withShipper: boolean,
  product: { shipperAvailable: boolean }
): string | null {
  if (withShipper && !product.shipperAvailable) {
    return "У товара нет шиппера";
  }
  return null;
}

/** Целое число из JSON-поля (number или строка из цифр), иначе null. */
export function toIntOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  return null;
}
