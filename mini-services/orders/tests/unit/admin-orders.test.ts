import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { GET } from "@/app/api/admin/orders/route";
import { GET as GET_ORDER, PATCH } from "@/app/api/admin/orders/[id]/route";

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

  it("GET заказа по id: позиции и оплаты; без cookie → 401; неизвестный → 404", async () => {
    const order = await createOrder();
    await addItem(order.id, { productId: 101 });
    await db.payment.create({
      data: { orderId: order.id, sequence: 1, amount: 100, kind: "manual" },
    });

    const params = { params: Promise.resolve({ id: order.id }) };
    const response = await GET_ORDER(
      new NextRequest(`${ORIGIN}/api/admin/orders/${order.id}`, { headers: COOKIE_HEADERS }),
      params,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      order: { items: unknown[]; payments: { amount: number }[] };
    };
    expect(body.order.items).toHaveLength(1);
    expect(body.order.payments).toHaveLength(1);

    const unauthorized = await GET_ORDER(
      new NextRequest(`${ORIGIN}/api/admin/orders/${order.id}`),
      params,
    );
    expect(unauthorized.status).toBe(401);

    const missing = await GET_ORDER(
      new NextRequest(`${ORIGIN}/api/admin/orders/missing`, { headers: COOKIE_HEADERS }),
      { params: Promise.resolve({ id: "missing" }) },
    );
    expect(missing.status).toBe(404);
  });

  it("фильтр по товару и счётчик покупателей", async () => {
    const first = await createOrder({ number: "КМ-710001", phone: "+7 900 000-00-01" });
    const second = await createOrder({ number: "КМ-710002", phone: "+7 900 000-00-02" });
    const third = await createOrder({ number: "КМ-710003", phone: "+7 900 000-00-01" });
    await addItem(first.id, { productId: 101 });
    await addItem(second.id, { productId: 101 });
    await addItem(third.id, { productId: 101 });
    await addItem(second.id, { productId: 202, nameOriginal: "Ken doll" });

    const response = await GET(
      new NextRequest(`${ORIGIN}/api/admin/orders?productIds=101`, { headers: COOKIE_HEADERS }),
    );
    const body = (await response.json()) as {
      orders: { id: string }[];
      total: number;
      buyersCount: number;
      productOrdersCount: number;
    };
    expect(body.total).toBe(3);
    expect(body.orders).toHaveLength(3);
    // Один и тот же телефон в двух заказах - это один покупатель
    expect(body.buyersCount).toBe(2);
    expect(body.productOrdersCount).toBe(3);

    // Несколько товаров: заказы с любым из них, покупатели - без дублей
    const both = await GET(
      new NextRequest(`${ORIGIN}/api/admin/orders?productIds=101,202`, {
        headers: COOKIE_HEADERS,
      }),
    );
    const bothBody = (await both.json()) as { total: number; buyersCount: number };
    expect(bothBody.total).toBe(3);
    expect(bothBody.buyersCount).toBe(2);
  });

  it("фильтры по способу доставки и ТК", async () => {
    await createOrder({ number: "КМ-720001", delivery: "pickup", carrier: "" });
    await createOrder({ number: "КМ-720002", delivery: "courier", carrier: "post" });
    await createOrder({ number: "КМ-720003", delivery: "courier", carrier: "yandex" });

    async function numbers(query: string): Promise<string[]> {
      const response = await GET(
        new NextRequest(`${ORIGIN}/api/admin/orders?${query}`, { headers: COOKIE_HEADERS }),
      );
      const body = (await response.json()) as { orders: { number: string }[] };
      return body.orders.map((order) => order.number).sort();
    }

    expect(await numbers("delivery=pickup")).toEqual(["КМ-720001"]);
    expect(await numbers("delivery=courier")).toEqual(["КМ-720002", "КМ-720003"]);
    expect(await numbers("carrier=post")).toEqual(["КМ-720002"]);
  });

  it("?products=1 - товары из позиций без дублей, EN-название", async () => {
    const order = await createOrder();
    await addItem(order.id, { productId: 101, name: "Кукла", nameOriginal: "Barbie doll" });
    await addItem(order.id, { productId: 101, name: "Кукла", nameOriginal: "Barbie doll" });
    await addItem(order.id, { productId: 202, name: "Кен", nameOriginal: "" });

    const response = await GET(
      new NextRequest(`${ORIGIN}/api/admin/orders?products=1`, { headers: COOKIE_HEADERS }),
    );
    const body = (await response.json()) as {
      products: { productId: number; name: string }[];
    };
    expect(body.products).toEqual([
      { productId: 101, name: "Barbie doll" },
      { productId: 202, name: "Кен" },
    ]);
  });

  it("PATCH: трек-номер, стоимость доставки и её оплата", async () => {
    const order = await createOrder();
    const patch = (body: unknown) =>
      PATCH(patchRequest(order.id, body), { params: Promise.resolve({ id: order.id }) });

    const track = await patch({ trackNumber: "RU123456789" });
    expect(track.status).toBe(200);
    const trackBody = (await track.json()) as { order: { trackNumber: string } };
    expect(trackBody.order.trackNumber).toBe("RU123456789");

    const cost = await patch({ deliveryCost: 500 });
    const costBody = (await cost.json()) as { order: { deliveryCost: number } };
    expect(costBody.order.deliveryCost).toBe(500);

    const paid = await patch({ deliveryPaid: true });
    const paidBody = (await paid.json()) as { order: { deliveryPaidAmount: number } };
    expect(paidBody.order.deliveryPaidAmount).toBe(500);

    // Уменьшение стоимости подрезает оплаченное
    const reduced = await patch({ deliveryCost: 300 });
    const reducedBody = (await reduced.json()) as { order: { deliveryPaidAmount: number } };
    expect(reducedBody.order.deliveryPaidAmount).toBe(300);

    // Нечего менять → 400
    expect((await patch({})).status).toBe(400);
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

    const badStatus = await PATCH(patchRequest(order.id, { status: "archived" }), {
      params: Promise.resolve({ id: order.id }),
    });
    expect(badStatus.status).toBe(400);
    expect((await db.order.findUnique({ where: { id: order.id } }))?.status).toBe("new");
  });

  it("hideCancelled=1 скрывает отменённые, явный статус имеет приоритет", async () => {
    const active = await createOrder({ number: "КМ-720001", status: "new" });
    await createOrder({ number: "КМ-720002", status: "cancelled" });

    const hidden = await GET(
      new NextRequest(`${ORIGIN}/api/admin/orders?hideCancelled=1`, { headers: COOKIE_HEADERS }),
    );
    const hiddenBody = (await hidden.json()) as { orders: { id: string }[]; total: number };
    expect(hiddenBody.total).toBe(1);
    expect(hiddenBody.orders.map((order) => order.id)).toEqual([active.id]);

    const explicit = await GET(
      new NextRequest(`${ORIGIN}/api/admin/orders?status=cancelled&hideCancelled=1`, {
        headers: COOKIE_HEADERS,
      }),
    );
    const explicitBody = (await explicit.json()) as { orders: { status: string }[]; total: number };
    expect(explicitBody.total).toBe(1);
    expect(explicitBody.orders[0]?.status).toBe("cancelled");
  });
});

afterEach(() => {
  // ничего: БД изолирована setup-файлом, серверы закрываются в своих тестах
});
