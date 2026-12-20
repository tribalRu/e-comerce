import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { GET } from "@/app/api/admin/analytics/route";

const ORIGIN = "http://127.0.0.1:3002";
const COOKIE_HEADERS = { cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}` };

let sequence = 0;

async function createOrder(overrides: Record<string, unknown> = {}) {
  sequence += 1;
  return db.order.create({
    data: {
      number: `КМ-9${String(sequence).padStart(5, "0")}`,
      cartId: "analytics-test",
      customerName: "Иван",
      phone: "+7 999 123-45-67",
      total: 100,
      ...overrides,
    },
  });
}

async function addItem(orderId: string, overrides: Record<string, unknown> = {}) {
  return db.orderItem.create({
    data: {
      orderId,
      productId: 101,
      name: "Кукла Барби",
      nameOriginal: "Barbie doll",
      price: 1000,
      image: "",
      quantity: 1,
      ...overrides,
    },
  });
}

function analyticsRequest(): NextRequest {
  return new NextRequest(`${ORIGIN}/api/admin/analytics`, { headers: COOKIE_HEADERS });
}

// Фейковый сайт: отвечает геокодеру координатами и записывает запросы
async function startSiteServer(): Promise<{
  received: { path: string; body: string }[];
  url: string;
  close: () => void;
}> {
  const received: { path: string; body: string }[] = [];
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += String(chunk)));
    request.on("end", () => {
      received.push({ path: request.url ?? "", body });
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ found: true, lat: 55.75, lon: 37.61 }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { received, url: `http://127.0.0.1:${port}`, close: () => server.close() };
}

async function withSiteServer<T>(run: (site: Awaited<ReturnType<typeof startSiteServer>>) => Promise<T>): Promise<T> {
  const site = await startSiteServer();
  const previous = process.env.SITE_INTERNAL_URL;
  process.env.SITE_INTERNAL_URL = site.url;
  try {
    return await run(site);
  } finally {
    site.close();
    if (previous === undefined) delete process.env.SITE_INTERNAL_URL;
    else process.env.SITE_INTERNAL_URL = previous;
  }
}

beforeEach(async () => {
  // Мёртвый порт по умолчанию: тесты не зависят от запущенного сайта разработчика
  process.env.SITE_INTERNAL_URL = "http://127.0.0.1:1";
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
});

afterEach(() => {
  // БД изолирована setup-файлом, серверы закрываются в своих тестах
});

describe("админка orders: аналитика", () => {
  it("GET без cookie → 401", async () => {
    const response = await GET(new NextRequest(`${ORIGIN}/api/admin/analytics`));
    expect(response.status).toBe(401);
  });

  it("позиции: сумма количества по товару, EN-названия, алфавит; доставленные и отменённые заказы не в счёте", async () => {
    const first = await createOrder({ status: "new" });
    await addItem(first.id, { productId: 1, nameOriginal: "Barbie doll", quantity: 2 });
    await addItem(first.id, { productId: 2, nameOriginal: "Ken doll", quantity: 1 });

    const second = await createOrder({ status: "paid" });
    await addItem(second.id, { productId: 1, nameOriginal: "Barbie doll", quantity: 3 });

    const delivered = await createOrder({ status: "delivered" });
    await addItem(delivered.id, { productId: 3, nameOriginal: "Skipper", quantity: 10 });

    const cancelled = await createOrder({ status: "cancelled" });
    await addItem(cancelled.id, { productId: 4, nameOriginal: "Stacie", quantity: 10 });

    const response = await GET(analyticsRequest());
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: { productId: number; name: string; quantity: number }[];
    };
    expect(body.items).toEqual([
      { productId: 1, name: "Barbie doll", quantity: 5 },
      { productId: 2, name: "Ken doll", quantity: 1 },
    ]);
  });

  it("география: места доставки с координатами сайта, самовывоз отдельно", async () => {
    await createOrder({ addressCity: "Москва", addressRegion: "Москва" });
    await createOrder({ addressCity: "Москва", addressRegion: "Москва" });
    await createOrder({ addressCity: "Тверь", addressRegion: "Тверская область" });
    await createOrder({ delivery: "pickup" });
    await createOrder({ status: "delivered", addressCity: "Сочи" });

    const body = await withSiteServer(async (site) => {
      const response = await GET(analyticsRequest());
      expect(response.status).toBe(200);
      // По одному запросу на уникальное место, доставленные заказы не геокодируются
      expect(site.received.map((row) => row.path)).toEqual([
        "/api/internal/geocode",
        "/api/internal/geocode",
      ]);
      return (await response.json()) as {
        destinations: {
          place: string;
          region: string;
          count: number;
          lat: number | null;
          lon: number | null;
        }[];
      };
    });

    // Самовывоз - магазин в Москве: входит в московскую точку
    expect(body.destinations).toEqual([
      { place: "Москва", region: "Москва", count: 3, lat: 55.75, lon: 37.61 },
      { place: "Тверь", region: "Тверская область", count: 1, lat: 55.75, lon: 37.61 },
    ]);
    // Доставленный заказ в географии не участвует
    expect(body.destinations.some((row) => row.place === "Сочи")).toBe(false);
  });

  it("сайт недоступен → 200 без координат (аналитика не ломается)", async () => {
    await createOrder({ addressCity: "Казань", addressRegion: "Татарстан" });

    const response = await GET(analyticsRequest());
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      destinations: { place: string; lat: number | null; lon: number | null }[];
    };
    expect(body.destinations).toEqual([
      { place: "Казань", region: "Татарстан", count: 1, lat: null, lon: null },
    ]);
  });
});
