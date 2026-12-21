import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { PATCH } from "@/app/api/account/orders/route";
import { startFakeOrders, type FakeOrders, type FakeOrdersRequest } from "./helpers/fake-orders";

const ORIGIN = "http://localhost:3000";
const createdEmails: string[] = [];
let fake: FakeOrders | null = null;
let previousOrdersUrl: string | undefined;
let nextStatus = 200;

beforeAll(async () => {
  fake = await startFakeOrders((request) => {
    // Список заказов читается перед изменением - из него берутся старый адрес,
    // способ доставки, номер и почта покупателя для письма.
    if (request.method === "GET") {
      return {
        body: {
          orders: [
            {
              id: "o1",
              number: "Z-100",
              total: 1000,
              status: "new",
              delivery: "courier",
              address: "г. Томск, ул. Ленина, 1",
              customerName: "Иван",
              email: "buyer@example.com",
            },
          ],
        },
      };
    }
    return {
      status: nextStatus,
      body: nextStatus === 200 ? { order: { id: "o1" } } : { error: { code: "ORDER_LOCKED" } },
    };
  });
  previousOrdersUrl = process.env.ORDERS_URL;
  process.env.ORDERS_URL = fake.url;
});

afterAll(async () => {
  fake?.close();
  if (previousOrdersUrl === undefined) delete process.env.ORDERS_URL;
  else process.env.ORDERS_URL = previousOrdersUrl;
  await db.address.deleteMany({ where: { user: { email: { in: createdEmails } } } });
  await db.user.deleteMany({ where: { email: { in: createdEmails } } });
});

async function sessionCookie(): Promise<{ cookie: string; userId: string }> {
  const email = `orders-update-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  createdEmails.push(email);
  const signUp = await auth.api.signUpEmail({
    body: { email, password: "Orders-Doll-2026", name: "Заказы" },
  });
  await db.user.update({ where: { email }, data: { emailVerified: true } });
  const result = await auth.api.signInEmail({
    body: { email, password: "Orders-Doll-2026" },
    returnHeaders: true,
  });
  return { cookie: result.headers.get("set-cookie")?.split(";")[0] ?? "", userId: signUp.user.id };
}

function patchRequest(cookie: string | null, body: unknown, origin = ORIGIN): NextRequest {
  return new NextRequest(`${ORIGIN}/api/account/orders`, {
    method: "PATCH",
    headers: {
      origin,
      host: "localhost:3000",
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

function lastPatch(): FakeOrdersRequest | undefined {
  return fake?.requests.filter((request) => request.method === "PATCH").at(-1);
}

describe("PATCH /api/account/orders", () => {
  it("без сессии → 401, с чужим Origin → 403", async () => {
    expect((await PATCH(patchRequest(null, { orderId: "o1" }))).status).toBe(401);
    const { cookie } = await sessionCookie();
    expect(
      (await PATCH(patchRequest(cookie, { orderId: "o1" }, "https://evil.example"))).status,
    ).toBe(403);
  });

  it("сохранённый адрес: доставка и ТК берутся из него, уходит в orders", async () => {
    const { cookie, userId } = await sessionCookie();
    const address = await db.address.create({
      data: {
        userId,
        text: "Томская область, село Тимирязевское",
        region: "Томская область",
        city: "село Тимирязевское",
        street: "улица Некрасова, 4",
        postalCode: "644123",
        method: "carrier",
        carrier: "post",
      },
    });
    const response = await PATCH(patchRequest(cookie, { orderId: "o1", addressId: address.id }));
    expect(response.status).toBe(200);
    const sent = JSON.parse(lastPatch()?.body ?? "{}") as Record<string, unknown>;
    expect(sent).toMatchObject({
      orderId: "o1",
      userId,
      delivery: "courier",
      carrier: "post",
      addressParts: { region: "Томская область", postalCode: "644123" },
    });
  });

  it("новый адрес: сохраняется в «Адреса» покупателя", async () => {
    const { cookie, userId } = await sessionCookie();
    const response = await PATCH(
      patchRequest(cookie, {
        orderId: "o1",
        region: "Томская область",
        city: "Томск",
        street: "улица Ленина, 1",
        postalCode: "634000",
        delivery: "pickup",
      }),
    );
    expect(response.status).toBe(200);
    const saved = await db.address.findFirst({ where: { userId } });
    expect(saved).toMatchObject({
      region: "Томская область",
      city: "Томск",
      street: "улица Ленина, 1",
      postalCode: "634000",
    });
    expect(JSON.parse(lastPatch()?.body ?? "{}")).toMatchObject({ delivery: "pickup" });
  });

  it("только самовывоз: адрес не трогается и новый не сохраняется", async () => {
    const { cookie, userId } = await sessionCookie();
    const before = await db.address.count({ where: { userId } });
    const response = await PATCH(patchRequest(cookie, { orderId: "o1", delivery: "pickup" }));
    expect(response.status).toBe(200);
    expect(await db.address.count({ where: { userId } })).toBe(before);
    const sent = JSON.parse(lastPatch()?.body ?? "{}") as Record<string, unknown>;
    expect(sent).toMatchObject({ orderId: "o1", delivery: "pickup" });
    expect(sent.addressParts).toBeUndefined();
  });

  it("перед изменением читает заказ (для письма о смене доставки)", async () => {
    const { cookie } = await sessionCookie();
    if (fake) fake.requests.length = 0;
    const response = await PATCH(patchRequest(cookie, { orderId: "o1", delivery: "pickup" }));
    expect(response.status).toBe(200);
    expect(fake?.requests[0]?.method).toBe("GET");
    expect(fake?.requests.at(-1)?.method).toBe("PATCH");
  });

  it("orders ответил 409 (заказ отгружен) → 409 с текстом", async () => {
    const { cookie } = await sessionCookie();
    nextStatus = 409;
    try {
      const response = await PATCH(
        patchRequest(cookie, { orderId: "o1", region: "X", street: "Y" }),
      );
      expect(response.status).toBe(409);
      const body = (await response.json()) as { error: string };
      expect(body.error).toContain("отгружен");
    } finally {
      nextStatus = 200;
    }
  });
});
