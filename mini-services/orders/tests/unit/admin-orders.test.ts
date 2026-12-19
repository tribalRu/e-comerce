import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { GET } from "@/app/api/admin/orders/route";
import { PATCH } from "@/app/api/admin/orders/[id]/route";

const ORIGIN = "http://127.0.0.1:3002";
const COOKIE_HEADERS = { cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}` };
const MUTATION_HEADERS = {
  origin: ORIGIN,
  host: "127.0.0.1:3002",
  ...COOKIE_HEADERS,
};

let sequence = 0;

async function createOrder(overrides: Record<string, unknown> = {}) {
  sequence += 1;
  return db.order.create({
    data: {
      number: `КМ-8${String(sequence).padStart(5, "0")}`,
      cartId: "admin-test",
      customerName: "Иван",
      phone: "+7 999 123-45-67",
      total: 100,
      userId: "user-1",
      ...overrides,
    },
  });
}

function patchRequest(
  id: string,
  body: unknown,
  headers: Record<string, string> = MUTATION_HEADERS,
): NextRequest {
  return new NextRequest(`${ORIGIN}/api/admin/orders/${id}`, {
    method: "PATCH",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

// Фейковый сайт: принимает уведомления о статусе и записывает их
async function startSiteServer(): Promise<{
  received: { path: string; body: string; signature?: string }[];
  url: string;
  close: () => void;
}> {
  const received: { path: string; body: string; signature?: string }[] = [];
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += String(chunk)));
    request.on("end", () => {
      received.push({
        path: request.url ?? "",
        body,
        signature: request.headers["x-internal-signature"] as string | undefined,
      });
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { received, url: `http://127.0.0.1:${port}`, close: () => server.close() };
}

beforeEach(async () => {
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
});

describe("админка orders API", () => {
  it("GET без cookie → 401", async () => {
    const response = await GET(new NextRequest(`${ORIGIN}/api/admin/orders`));
    expect(response.status).toBe(401);
  });

  it("GET с cookie отдаёт список и число новых", async () => {
    const order = await createOrder();
    const response = await GET(
      new NextRequest(`${ORIGIN}/api/admin/orders`, { headers: COOKIE_HEADERS }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { orders: { id: string }[] };
    expect(body.orders.some((row) => row.id === order.id)).toBe(true);

    const countResponse = await GET(
      new NextRequest(`${ORIGIN}/api/admin/orders?count=1`, { headers: COOKIE_HEADERS }),
    );
    expect(((await countResponse.json()) as { count: number }).count).toBeGreaterThanOrEqual(1);
  });

  it("поиск по имени без учёта регистра (кириллица) и пагинация", async () => {
    await createOrder({ number: "КМ-700001", customerName: "Иван А", phone: "+7 111" });
    await createOrder({ number: "КМ-700002", customerName: "Иван Б", phone: "+7 222" });
    await createOrder({ number: "КМ-700003", customerName: "Пётр", phone: "+7 333" });

    const found = await GET(
      new NextRequest(`${ORIGIN}/api/admin/orders?q=иван`, { headers: COOKIE_HEADERS }),
    );
    const foundBody = (await found.json()) as { orders: { number: string }[]; total: number };
    expect(foundBody.total).toBe(2);
    expect(foundBody.orders.map((order) => order.number).sort()).toEqual([
      "КМ-700001",
      "КМ-700002",
    ]);

    // offset выбирает остаток после первой страницы (PAGE_SIZE=200)
    const page2 = await GET(
      new NextRequest(`${ORIGIN}/api/admin/orders?offset=2`, { headers: COOKIE_HEADERS }),
    );
    const page2Body = (await page2.json()) as { orders: unknown[]; total: number };
    expect(page2Body.total).toBe(3);
    expect(page2Body.orders).toHaveLength(1);
  });

  it("PATCH меняет статус и уведомляет сайт подписанным запросом", async () => {
    const received: { path: string; body: string; signature?: string }[] = [];
    const server = http.createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += String(chunk)));
      request.on("end", () => {
        received.push({
          path: request.url ?? "",
          body,
          signature: request.headers["x-internal-signature"] as string | undefined,
        });
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ ok: true }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const previous = process.env.SITE_INTERNAL_URL;
    process.env.SITE_INTERNAL_URL = `http://127.0.0.1:${port}`;
    try {
      const order = await createOrder({ status: "new", email: "buyer@example.com" });
      const response = await PATCH(patchRequest(order.id, { status: "shipped" }), {
        params: Promise.resolve({ id: order.id }),
      });
      expect(response.status).toBe(200);
      expect((await db.order.findUnique({ where: { id: order.id } }))?.status).toBe("shipped");
      expect(received).toHaveLength(1);
      expect(received[0].path).toBe("/api/internal/order-notify");
      expect(JSON.parse(received[0].body)).toMatchObject({
        userId: "user-1",
        orderId: order.id,
        status: "shipped",
        number: order.number,
        email: "buyer@example.com",
      });
      expect(received[0].signature).toMatch(/^[a-f0-9]{64}$/);
    } finally {
      server.close();
      if (previous === undefined) delete process.env.SITE_INTERNAL_URL;
      else process.env.SITE_INTERNAL_URL = previous;
    }
  });

  it("notifyTelegram: false - сайт не уведомляется", async () => {
    const site = await startSiteServer();
    const previous = process.env.SITE_INTERNAL_URL;
    process.env.SITE_INTERNAL_URL = site.url;
    try {
      const order = await createOrder({ status: "new" });
      const response = await PATCH(
        patchRequest(order.id, { status: "paid", notifyTelegram: false }),
        { params: Promise.resolve({ id: order.id }) },
      );
      expect(response.status).toBe(200);
      expect((await db.order.findUnique({ where: { id: order.id } }))?.status).toBe("paid");
      expect(site.received).toHaveLength(0);
    } finally {
      site.close();
      if (previous === undefined) delete process.env.SITE_INTERNAL_URL;
      else process.env.SITE_INTERNAL_URL = previous;
    }
  });

  it("PATCH при недоступном сайте всё равно сохраняет статус", async () => {
    const order = await createOrder({ status: "new" });
    const response = await PATCH(patchRequest(order.id, { status: "paid" }), {
      params: Promise.resolve({ id: order.id }),
    });
    expect(response.status).toBe(200);
    expect((await db.order.findUnique({ where: { id: order.id } }))?.status).toBe("paid");
  });

  it("PATCH без Origin → 403, неизвестный статус → 400", async () => {
    const order = await createOrder();
    const noOrigin = await PATCH(
      patchRequest(order.id, { status: "paid" }, COOKIE_HEADERS),
      { params: Promise.resolve({ id: order.id }) },
    );
    expect(noOrigin.status).toBe(403);

    const badStatus = await PATCH(patchRequest(order.id, { status: "delivered" }), {
      params: Promise.resolve({ id: order.id }),
    });
    expect(badStatus.status).toBe(400);
    expect((await db.order.findUnique({ where: { id: order.id } }))?.status).toBe("new");
  });
});

afterEach(() => {
  // ничего: БД изолирована setup-файлом, серверы закрываются в своих тестах
});
