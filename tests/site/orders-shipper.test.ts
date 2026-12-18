// Шиппер в заказе: расчёт надбавки и нормализация устаревшего выбора.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";

// cookie-банка: маршрут заказа читает cartId через next/headers
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) } : undefined,
    set: (name: string, value: string) => {
      jar.set(name, value);
    },
  }),
}));

import { priceOrderItems } from "@/app/api/orders/_pricing";
import { POST } from "@/app/api/orders/route";
import { startFakeOrders } from "./helpers/fake-orders";

const line = (over: { quantity?: number; withShipper?: boolean; price?: number; shipperAvailable?: boolean } = {}) => ({
  quantity: over.quantity ?? 1,
  withShipper: over.withShipper ?? false,
  product: {
    price: over.price ?? 1000,
    shipperAvailable: over.shipperAvailable ?? true,
  },
});

describe("priceOrderItems", () => {
  it("с шиппером: shipperFee = надбавка, total включает её за каждую единицу", () => {
    const result = priceOrderItems([line({ quantity: 2, withShipper: true })], 500);

    expect(result.total).toBe(3000);
    expect(result.items).toEqual([{ withShipper: true, shipperFee: 500 }]);
  });

  it("шиппер снят у товара: выбор нормализуется, надбавки нет", () => {
    const result = priceOrderItems([line({ withShipper: true, shipperAvailable: false })], 500);

    expect(result.total).toBe(1000);
    expect(result.items).toEqual([{ withShipper: false, shipperFee: 0 }]);
  });

  it("POST /api/orders: снапшот шиппера и total уходят в сервис заказов, корзина очищается", async () => {
    const fake = await startFakeOrders(() => ({
      status: 201,
      body: {
        order: { id: "order-1", number: "КМ-000001", total: 3000, createdAt: new Date().toISOString() },
      },
    }));
    const previousOrdersUrl = process.env.ORDERS_URL;
    process.env.ORDERS_URL = fake.url;
    const cartId = `order-cart-${Math.floor(Math.random() * 1e9)}`;
    const category = await db.category.create({
      data: { slug: `order-cat-${Math.floor(Math.random() * 1e9)}`, name: "Заказы шиппер" },
    });
    const product = await db.product.create({
      data: {
        slug: `order-shipper-${Math.floor(Math.random() * 1e9)}`,
        name: "Кукла заказа",
        description: "",
        price: 1000,
        image: "",
        stock: 5,
        status: "published",
        shipperAvailable: true,
        categoryId: category.id,
      },
    });
    try {
      await db.siteSettings.upsert({
        where: { id: 1 },
        create: { id: 1, shipperSurcharge: 500 },
        update: { shipperSurcharge: 500 },
      });
      await db.cartItem.create({
        data: { cartId, productId: product.id, quantity: 2, withShipper: true },
      });
      jar.set("km_cart", cartId);

      const request = new NextRequest("http://localhost:3000/api/orders", {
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
      const response = await POST(request);
      if (response.status !== 201) console.log("POST order error:", await response.clone().text());
      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        order: { id: string; total: number; items: { withShipper: boolean; shipperFee: number }[] };
      };
      expect(body.order.total).toBe(3000);
      expect(body.order.items[0]).toMatchObject({ withShipper: true, shipperFee: 500 });

      // В сервис заказов ушёл снапшот позиции и итог с надбавкой
      expect(fake.requests).toHaveLength(1);
      expect(fake.requests[0].path).toBe("/api/internal/orders");
      const sent = JSON.parse(fake.requests[0].body) as {
        total: number;
        items: { productId: number; quantity: number; withShipper: boolean; shipperFee: number }[];
      };
      expect(sent.total).toBe(3000);
      expect(sent.items[0]).toMatchObject({
        productId: product.id,
        quantity: 2,
        withShipper: true,
        shipperFee: 500,
      });

      // Корзина очищена после успешного создания заказа
      expect(await db.cartItem.count({ where: { cartId } })).toBe(0);
    } finally {
      fake.close();
      if (previousOrdersUrl === undefined) delete process.env.ORDERS_URL;
      else process.env.ORDERS_URL = previousOrdersUrl;
      await db.product.delete({ where: { id: product.id } });
      await db.category.delete({ where: { id: category.id } });
    }
  });

  it("POST /api/orders: сервис заказов недоступен → 502, корзина цела", async () => {
    const previousOrdersUrl = process.env.ORDERS_URL;
    // Порт, на котором никто не слушает
    process.env.ORDERS_URL = "http://127.0.0.1:41997";
    const cartId = `order-cart-down-${Math.floor(Math.random() * 1e9)}`;
    const category = await db.category.create({
      data: { slug: `order-cat-down-${Math.floor(Math.random() * 1e9)}`, name: "Заказы недоступны" },
    });
    const product = await db.product.create({
      data: {
        slug: `order-down-${Math.floor(Math.random() * 1e9)}`,
        name: "Кукла без сервиса",
        description: "",
        price: 1000,
        image: "",
        stock: 5,
        status: "published",
        categoryId: category.id,
      },
    });
    try {
      await db.cartItem.create({ data: { cartId, productId: product.id, quantity: 1 } });
      jar.set("km_cart", cartId);
      const request = new NextRequest("http://localhost:3000/api/orders", {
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
      const response = await POST(request);
      expect(response.status).toBe(502);
      expect(await db.cartItem.count({ where: { cartId } })).toBe(1);
    } finally {
      if (previousOrdersUrl === undefined) delete process.env.ORDERS_URL;
      else process.env.ORDERS_URL = previousOrdersUrl;
      await db.product.delete({ where: { id: product.id } });
      await db.category.delete({ where: { id: category.id } });
    }
  });

  it("без выбора — без надбавки; смешанные позиции суммируются", () => {
    const result = priceOrderItems(
      [line({}), line({ withShipper: true, price: 2000 })],
      500,
    );

    expect(result.total).toBe(1000 + 2500);
    expect(result.items).toEqual([
      { withShipper: false, shipperFee: 0 },
      { withShipper: true, shipperFee: 500 },
    ]);
  });
});
