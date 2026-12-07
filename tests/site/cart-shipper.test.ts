// Шиппер в корзине: нормализация выбора, надбавка в subtotal, валидация PATCH.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { getCartState, validateWithShipper } from "@/app/api/cart/_state";

let cartId: string;
let categoryId: number;

async function createProduct(overrides: { shipperAvailable?: boolean; price?: number } = {}) {
  return db.product.create({
    data: {
      slug: `cart-shipper-${Math.floor(Math.random() * 1e9)}`,
      name: "Кукла корзины",
      description: "",
      price: overrides.price ?? 1000,
      image: "",
      stock: 10,
      status: "published",
      shipperAvailable: overrides.shipperAvailable ?? true,
      categoryId,
    },
    select: { id: true },
  });
}

beforeEach(async () => {
  cartId = `cart-${Math.floor(Math.random() * 1e9)}`;
  const category = await db.category.create({
    data: { slug: `cart-cat-${Math.floor(Math.random() * 1e9)}`, name: "Корзина" },
  });
  categoryId = category.id;
  await db.siteSettings.upsert({
    where: { id: 1 },
    create: { id: 1, shipperSurcharge: 500 },
    update: { shipperSurcharge: 500 },
  });
});

afterEach(async () => {
  await db.cartItem.deleteMany({ where: { cartId } });
  await db.product.deleteMany({ where: { categoryId } });
  await db.category.deleteMany({ where: { id: categoryId } });
});

describe("getCartState — шиппер", () => {
  it("withShipper=true: надбавка за каждую единицу в subtotal", async () => {
    const product = await createProduct({ price: 1000 });
    await db.cartItem.create({
      data: { cartId, productId: product.id, quantity: 2, withShipper: true },
    });

    const state = await getCartState(cartId);

    expect(state.shipperSurcharge).toBe(500);
    expect(state.items[0]?.withShipper).toBe(true);
    // (1000 + 500) × 2
    expect(state.subtotal).toBe(3000);
  });

  it("шиппер снят у товара: выбор нормализуется, надбавки нет", async () => {
    const product = await createProduct({ shipperAvailable: false, price: 1000 });
    await db.cartItem.create({
      data: { cartId, productId: product.id, quantity: 1, withShipper: true },
    });

    const state = await getCartState(cartId);

    expect(state.items[0]?.withShipper).toBe(false);
    expect(state.subtotal).toBe(1000);
  });

  it("withShipper=false: subtotal без надбавки", async () => {
    const product = await createProduct({ price: 1000 });
    await db.cartItem.create({
      data: { cartId, productId: product.id, quantity: 3, withShipper: false },
    });

    const state = await getCartState(cartId);

    expect(state.subtotal).toBe(3000);
  });

  it("надбавка 0: суммы не меняются", async () => {
    await db.siteSettings.update({ where: { id: 1 }, data: { shipperSurcharge: 0 } });
    const product = await createProduct({ price: 1000 });
    await db.cartItem.create({
      data: { cartId, productId: product.id, quantity: 2, withShipper: true },
    });

    const state = await getCartState(cartId);

    expect(state.subtotal).toBe(2000);
  });
});

describe("validateWithShipper", () => {
  it("true для товара без шиппера → ошибка", () => {
    expect(validateWithShipper(true, { shipperAvailable: false })).toMatch(/нет шиппера/i);
  });

  it("true для товара с шиппером и false для любого → ok", () => {
    expect(validateWithShipper(true, { shipperAvailable: true })).toBeNull();
    expect(validateWithShipper(false, { shipperAvailable: false })).toBeNull();
  });
});
