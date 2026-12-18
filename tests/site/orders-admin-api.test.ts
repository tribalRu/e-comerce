import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { GET } from "@/app/api/admin/orders/route";
import { PATCH } from "@/app/api/admin/orders/[id]/route";

const ADMIN_COOKIE_HEADERS = { cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}` };
// Браузер не отправляет Origin на same-origin GET, поэтому мутации и чтения
// тестируются с разными наборами заголовков.
const ADMIN_MUTATION_HEADERS = {
  origin: "http://localhost:3000",
  host: "localhost:3000",
  ...ADMIN_COOKIE_HEADERS,
};

async function createOrder(): Promise<string> {
  const order = await db.order.create({
    data: {
      number: `КМ-${Math.floor(100000 + Math.random() * 900000)}`,
      cartId: "test-cart",
      customerName: "Иван",
      phone: "+7 999 123-45-67",
      total: 4990,
    },
    select: { id: true },
  });
  return order.id;
}

function patchRequest(id: string, body: unknown, headers: Record<string, string>): NextRequest {
  return new NextRequest(`http://localhost:3000/api/admin/orders/${id}`, {
    method: "PATCH",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function list(query = ""): Promise<{ status: number; orders: { id: string }[] }> {
  const request = new NextRequest(`http://localhost:3000/api/admin/orders${query}`, {
    headers: ADMIN_COOKIE_HEADERS,
  });
  const response = await GET(request);
  const body = response.ok
    ? ((await response.json()) as { orders: { id: string }[] })
    : { orders: [] };
  return { status: response.status, orders: body.orders };
}

describe("админка заказов API", () => {
  it("PATCH меняет статус", async () => {
    const id = await createOrder();
    const response = await PATCH(patchRequest(id, { status: "shipped" }, ADMIN_MUTATION_HEADERS), {
      params: Promise.resolve({ id }),
    });
    expect(response.status).toBe(200);
    expect((await db.order.findUnique({ where: { id } }))?.status).toBe("shipped");
  });

  it("PATCH: неизвестный статус → 400", async () => {
    const id = await createOrder();
    const response = await PATCH(patchRequest(id, { status: "delivered" }, ADMIN_MUTATION_HEADERS), {
      params: Promise.resolve({ id }),
    });
    expect(response.status).toBe(400);
    expect((await db.order.findUnique({ where: { id } }))?.status).toBe("new");
  });

  it("PATCH без админской cookie → 401", async () => {
    const id = await createOrder();
    const response = await PATCH(
      patchRequest(id, { status: "paid" }, { origin: "http://localhost:3000", host: "localhost:3000" }),
      { params: Promise.resolve({ id }) },
    );
    expect(response.status).toBe(401);
  });

  it("GET без Origin (как браузер) отдаёт список заказов с позициями", async () => {
    const id = await createOrder();
    const { status, orders } = await list();
    expect(status).toBe(200);
    const found = orders.find((order) => order.id === id) as
      | { id: string; items?: unknown[] }
      | undefined;
    expect(found).toBeTruthy();
    expect(Array.isArray(found?.items)).toBe(true);
  });

  it("GET без cookie → 401", async () => {
    const request = new NextRequest("http://localhost:3000/api/admin/orders");
    const response = await GET(request);
    expect(response.status).toBe(401);
  });

  it("GET ?count=1 отдаёт число новых заказов", async () => {
    await createOrder();
    const request = new NextRequest("http://localhost:3000/api/admin/orders?count=1", {
      headers: ADMIN_COOKIE_HEADERS,
    });
    const response = await GET(request);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { count: number };
    expect(body.count).toBeGreaterThanOrEqual(1);
  });

  it("поиск по имени не зависит от регистра (кириллица)", async () => {
    const id = await createOrder();
    const { orders } = await list("?q=иван");
    expect(orders.some((order) => order.id === id)).toBe(true);
  });

  it("поиск по цифрам телефона находит отформатированный номер", async () => {
    const id = await createOrder();
    const { orders } = await list("?q=999123");
    expect(orders.some((order) => order.id === id)).toBe(true);
  });
});
