// /api/cart/[itemId] — PATCH (изменить количество) и DELETE (удалить позицию).
// Контракт (worklog.md): item должен принадлежать текущей корзине (иначе 404);
// quantity <= 0 удаляет позицию; quantity ограничивается product.stock.
// PATCH по позиции неопубликованного товара — 404 (позиция скрыта из корзины);
// DELETE работает для любой позиции, чтобы такую строку можно было убрать.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isPublished } from "@/lib/product-filters";
import { getCartState, readCartId, toIntOrNull, validateWithShipper } from "../_state";
import { maxPurchasable } from "@/lib/purchase-limit";

// PATCH /api/cart/[itemId] — body { quantity: number }.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ itemId: string }> }
) {
  try {
    const { itemId } = await params;
    const cartId = await readCartId();
    if (!cartId) {
      return NextResponse.json(
        { error: "Элемент корзины не найден" },
        { status: 404 }
      );
    }

    const body = await request.json().catch(() => null);
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Некорректное тело запроса" },
        { status: 400 }
      );
    }
    const rawQuantity = (body as Record<string, unknown>).quantity;
    const quantity = toIntOrNull(rawQuantity);
    const rawShipper = (body as Record<string, unknown>).withShipper;
    // withShipper опционален (старый клиент меняет только количество)
    if (rawShipper !== undefined && typeof rawShipper !== "boolean") {
      return NextResponse.json(
        { error: "withShipper должен быть true или false" },
        { status: 400 }
      );
    }
    // Переданное, но невалидное количество — всегда 400, даже если рядом
    // валидный withShipper: контракт не должен нарушаться молча.
    if (rawQuantity !== undefined && quantity === null) {
      return NextResponse.json(
        { error: "Некорректное количество (ожидается целое число)" },
        { status: 400 }
      );
    }
    if (rawQuantity === undefined && rawShipper === undefined) {
      return NextResponse.json(
        { error: "Некорректное количество (ожидается целое число)" },
        { status: 400 }
      );
    }

    const item = await db.cartItem.findFirst({
      where: { id: itemId, cartId },
      include: { product: { select: { stock: true, status: true, shipperAvailable: true, orderable: true } } },
    });
    // Позиция неопубликованного товара скрыта из корзины — для витрины её нет
    if (!item || !isPublished(item.product)) {
      return NextResponse.json(
        { error: "Элемент корзины не найден" },
        { status: 404 }
      );
    }

    // Удаление позиции (quantity <= 0) важнее выбора шиппера: убирать нечего.
    if (quantity !== null && quantity <= 0) {
      await db.cartItem.delete({ where: { id: item.id } });
      return NextResponse.json(await getCartState(cartId));
    }

    if (rawShipper !== undefined) {
      const shipperError = validateWithShipper(rawShipper, item.product);
      if (shipperError) {
        return NextResponse.json({ error: shipperError }, { status: 400 });
      }
    }

    await db.cartItem.update({
      where: { id: item.id },
      data: {
        ...(quantity !== null
          ? { quantity: Math.min(quantity, maxPurchasable(item.product)) }
          : {}),
        ...(rawShipper !== undefined ? { withShipper: rawShipper } : {}),
      },
    });

    return NextResponse.json(await getCartState(cartId));
  } catch (error) {
    console.error("PATCH /api/cart/[itemId]:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}

// DELETE /api/cart/[itemId] — удаляет позицию (с проверкой владения).
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ itemId: string }> }
) {
  try {
    const { itemId } = await params;
    const cartId = await readCartId();
    if (!cartId) {
      return NextResponse.json(
        { error: "Элемент корзины не найден" },
        { status: 404 }
      );
    }

    const item = await db.cartItem.findFirst({
      where: { id: itemId, cartId },
    });
    if (!item) {
      return NextResponse.json(
        { error: "Элемент корзины не найден" },
        { status: 404 }
      );
    }

    await db.cartItem.delete({ where: { id: item.id } });
    return NextResponse.json(await getCartState(cartId));
  } catch (error) {
    console.error("DELETE /api/cart/[itemId]:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
