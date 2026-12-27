// Проверка остатков в сервисе закупок при оформлении заказа сайта:
// - товар учитывается (tracked=true) и остатка не хватает → 409 до создания заказа;
// - сервис недоступен или товар не учитывается → оформление идёт по Product.stock;
// - «под заказ» (orderable=true) остаток purchasing не ограничивает.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => {
      jar.set(name, value);
    },
  }),
}));

import { POST } from "@/app/api/orders/route";
import { startFakeOrders } from "./helpers/fake-orders";
import { startFakePurchasing } from "./helpers/fake-purchasing";

const originalPurchasingUrl = process.env.PURCHASING_URL;

function orderRequest(): NextRequest {
  return new NextRequest("http://localhost:3000/api/orders", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      idempotencyKey: crypto.randomUUID(),
      customerName: "Тестовый покупатель",
      phone: "+79990000000",
      address: "г. Москва, ул. Тестовая, 1",
      delivery: "courier",
      payment: "card",
    }),
  });
}

async function startFakeOrdersOk() {
  return startFakeOrders(() => ({
    status: 201,
    body: {
      order: { id: "order-1", number: "КМ-000001", total: 1000, createdAt: new Date().toISOString() },
    },
  }));
}

beforeEach(() => {
  jar.clear();
});

afterEach(() => {
  if (originalPurchasingUrl === undefined) delete process.env.PURCHASING_URL;
  else process.env.PURCHASING_URL = originalPurchasingUrl;
});

describe("checkout: остатки purchasing", () => {
  it("tracked и остатка не хватает → 409, заказ не создаётся, корзина цела", async () => {
    const purchasing = await startFakePurchasing((request) => {
      const productId = new URL(request.path, "http://localhost").searchParams.get("productId");
      return {
        body: {
          productId: Number(productId),
          tracked: true,
          available: 1,
          stocks: [
            {
              warehouseId: "w1",
              warehouseName: "Склад Магазина",
              warehouseKind: "store",
              quantity: 1,
              reserved: 0,
              available: 1,
            },
          ],
        },
      };
    });
    const orders = await startFakeOrdersOk();
    process.env.PURCHASING_URL = purchasing.url;
    process.env.ORDERS_URL = orders.url;

    const category = await db.category.create({
      data: { slug: `checkout-cat-${Math.floor(Math.random() * 1e9)}`, name: "Проверка остатков" },
    });
    const product = await db.product.create({
      data: {
        slug: `checkout-stock-${Math.floor(Math.random() * 1e9)}`,
        name: "Кукла проверочная",
        description: "",
        price: 1000,
        image: "",
        stock: 5,
        status: "published",
        categoryId: category.id,
      },
    });
    const cartId = `checkout-cart-${Math.floor(Math.random() * 1e9)}`;
    await db.cartItem.create({ data: { cartId, productId: product.id, quantity: 2 } });
    jar.set("km_cart", cartId);

    try {
      const response = await POST(orderRequest());
      expect(response.status).toBe(409);
      const body = (await response.json()) as { error: string };
      expect(body.error).toContain("на складах доступно 1 шт.");
      expect(await db.cartItem.count({ where: { cartId } })).toBe(1);
      expect(orders.requests).toHaveLength(0);

      expect(purchasing.requests).toHaveLength(1);
      expect(purchasing.requests[0].method).toBe("GET");
      expect(purchasing.requests[0].path).toBe(
        `/api/purchasing/stock?productId=${product.id}`,
      );
      expect(purchasing.requests[0].headers["x-internal-signature"]).toMatch(/^[a-f0-9]{64}$/);
      expect(purchasing.requests[0].headers["x-internal-timestamp"]).toMatch(/^\d+$/);
    } finally {
      purchasing.close();
      orders.close();
      await db.cartItem.deleteMany({ where: { cartId } });
      await db.product.delete({ where: { id: product.id } });
      await db.category.delete({ where: { id: category.id } });
    }
  });

  it("tracked=false → остаток purchasing не ограничивает, заказ создаётся", async () => {
    const purchasing = await startFakePurchasing(() => ({
      body: { productId: 0, tracked: false, available: 0, stocks: [] },
    }));
    const orders = await startFakeOrdersOk();
    process.env.PURCHASING_URL = purchasing.url;
    process.env.ORDERS_URL = orders.url;

    const category = await db.category.create({
      data: { slug: `checkout-cat2-${Math.floor(Math.random() * 1e9)}`, name: "Проверка fallback" },
    });
    const product = await db.product.create({
      data: {
        slug: `checkout-fallback-${Math.floor(Math.random() * 1e9)}`,
        name: "Кукла без учёта",
        description: "",
        price: 1000,
        image: "",
        stock: 5,
        status: "published",
        categoryId: category.id,
      },
    });
    const cartId = `checkout-cart2-${Math.floor(Math.random() * 1e9)}`;
    await db.cartItem.create({ data: { cartId, productId: product.id, quantity: 2 } });
    jar.set("km_cart", cartId);

    try {
      const response = await POST(orderRequest());
      expect(response.status).toBe(201);
      expect(orders.requests).toHaveLength(1);
    } finally {
      purchasing.close();
      orders.close();
      await db.cartItem.deleteMany({ where: { cartId } });
      await db.product.delete({ where: { id: product.id } });
      await db.category.delete({ where: { id: category.id } });
    }
  });

  it("товар «под заказ» (orderable) не проверяется в purchasing", async () => {
    const purchasing = await startFakePurchasing(() => ({
      body: {
        productId: 1,
        tracked: true,
        available: 0,
        stocks: [{ warehouseId: "w1", warehouseName: "Склад", warehouseKind: "store", quantity: 0, reserved: 0, available: 0 }],
      },
    }));
    const orders = await startFakeOrdersOk();
    process.env.PURCHASING_URL = purchasing.url;
    process.env.ORDERS_URL = orders.url;

    const category = await db.category.create({
      data: { slug: `checkout-cat3-${Math.floor(Math.random() * 1e9)}`, name: "Под заказ" },
    });
    const product = await db.product.create({
      data: {
        slug: `checkout-orderable-${Math.floor(Math.random() * 1e9)}`,
        name: "Кукла под заказ",
        description: "",
        price: 1000,
        image: "",
        stock: 0,
        orderable: true,
        status: "published",
        categoryId: category.id,
      },
    });
    const cartId = `checkout-cart3-${Math.floor(Math.random() * 1e9)}`;
    await db.cartItem.create({ data: { cartId, productId: product.id, quantity: 3 } });
    jar.set("km_cart", cartId);

    try {
      const response = await POST(orderRequest());
      expect(response.status).toBe(201);
      expect(purchasing.requests).toHaveLength(0);
      expect(orders.requests).toHaveLength(1);
    } finally {
      purchasing.close();
      orders.close();
      await db.cartItem.deleteMany({ where: { cartId } });
      await db.product.delete({ where: { id: product.id } });
      await db.category.delete({ where: { id: category.id } });
    }
  });
});
