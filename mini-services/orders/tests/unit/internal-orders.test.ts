import { createHash, createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { GET, POST } from "@/app/api/internal/orders/route";
import { GET as GET_PURCHASED } from "@/app/api/internal/orders/purchased/route";
import { PATCH as PATCH_ORDER } from "@/app/api/internal/orders/[id]/route";

const SECRET = process.env.INTERNAL_API_SECRET as string;
const BASE = "http://127.0.0.1:3002";

// Подпись того же контракта, что importer↔сайт
function signed(url: string, method: string, body = ""): NextRequest {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const { pathname, search } = new URL(url);
  const hash = createHash("sha256").update(body).digest("hex");
  const signature = createHmac("sha256", SECRET)
    .update(`${timestamp}.${method}.${pathname}${search}.${hash}`)
    .digest("hex");
  return new NextRequest(url, {
    method,
    headers: {
      "x-internal-timestamp": timestamp,
      "x-internal-signature": signature,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body || undefined,
  });
}

function orderBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    idempotencyKey: `key-${Math.random().toString(36).slice(2)}`,
    userId: "user-1",
    cartId: "cart-1",
    customerName: "Иван",
    phone: "+7 999 123-45-67",
    delivery: "courier",
    payment: "card",
    total: 4000,
    items: [
      {
        productId: 11,
        name: "Кукла Барби",
        price: 2000,
        image: "/images/a.webp",
        quantity: 2,
        withShipper: false,
        shipperFee: 0,
      },
    ],
    ...overrides,
  });
}

async function create(body: string): Promise<{ status: number; order?: { id: string; number: string } }> {
  const response = await POST(signed(`${BASE}/api/internal/orders`, "POST", body));
  const data = response.ok
    ? ((await response.json()) as { order: { id: string; number: string } })
    : {};
  return { status: response.status, ...data };
}

beforeEach(async () => {
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
  await db.counter.deleteMany();
});

describe("POST /api/internal/orders", () => {
  it("создаёт заказ со сквозным номером", async () => {
    const first = await create(orderBody());
    const second = await create(orderBody());
    expect(first.status).toBe(201);
    expect(first.order?.number).toBe("КМ-000001");
    expect(second.order?.number).toBe("КМ-000002");
  });

  it("сохраняет коды производителя из снапшота заказа", async () => {
    await create(
      orderBody({
        items: [
          {
            productId: 11,
            name: "Кукла Барби",
            nameOriginal: "Barbie Doll",
            price: 2000,
            image: "",
            quantity: 2,
            withShipper: false,
            shipperFee: 0,
            sourceCodes: JSON.stringify({ mattel: "HKT36", sku: "DL023A" }),
          },
        ],
      }),
    );
    const item = await db.orderItem.findFirst({ where: { productId: 11 } });
    expect(item?.nameOriginal).toBe("Barbie Doll");
    expect(item?.sourceCodes).toBe('{"mattel":"HKT36","sku":"DL023A"}');
  });

  it("сохраняет части адреса", async () => {
    await create(
      orderBody({
        address: "Томская область, село Тимирязевское, улица Некрасова, 4",
        addressParts: {
          region: "Томская область",
          city: "село Тимирязевское",
          street: "улица Некрасова, 4",
          line2: "",
          postalCode: "644123",
        },
      }),
    );
    const order = await db.order.findFirst();
    expect(order).toMatchObject({
      addressRegion: "Томская область",
      addressCity: "село Тимирязевское",
      postalCode: "644123",
    });
  });

  it("повтор с тем же idempotencyKey возвращает тот же заказ", async () => {
    const body = orderBody({ idempotencyKey: "repeat-key-1" });
    const first = await create(body);
    const second = await create(body);
    expect(second.order?.id).toBe(first.order?.id);
    expect(await db.order.count()).toBe(1);
  });

  it("неверная подпись → 401", async () => {
    const request = new NextRequest(`${BASE}/api/internal/orders`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: orderBody(),
    });
    expect((await POST(request)).status).toBe(401);
  });

  it("сумма не сходится с позициями → 400", async () => {
    expect((await create(orderBody({ total: 1 }))).status).toBe(400);
    expect(await db.order.count()).toBe(0);
  });
});

describe("GET /api/internal/orders", () => {
  it("история только этого покупателя", async () => {
    await create(orderBody({ userId: "user-1" }));
    await create(orderBody({ userId: "user-2" }));

    const response = await GET(
      signed(`${BASE}/api/internal/orders?userId=user-1`, "GET"),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { orders: { userId: string }[] };
    expect(body.orders).toHaveLength(1);
    expect(body.orders[0].userId).toBe("user-1");
  });
});

describe("PATCH /api/internal/orders/[id]", () => {
  async function patch(id: string, body: unknown) {
    const text = JSON.stringify(body);
    return PATCH_ORDER(signed(`${BASE}/api/internal/orders/${id}`, "PATCH", text), {
      params: Promise.resolve({ id }),
    });
  }

  it("покупатель меняет адрес, ТК и способ доставки до отгрузки", async () => {
    const created = await create(orderBody({ userId: "user-1" }));
    const id = created.order?.id ?? "";
    const response = await patch(id, {
      userId: "user-1",
      address: "Томская область, село Тимирязевское, улица Некрасова, 4",
      addressParts: {
        region: "Томская область",
        city: "село Тимирязевское",
        street: "улица Некрасова, 4",
        line2: "",
        postalCode: "644123",
      },
      delivery: "courier",
      carrier: "post",
    });
    expect(response.status).toBe(200);
    expect(await db.order.findUnique({ where: { id } })).toMatchObject({
      addressRegion: "Томская область",
      postalCode: "644123",
      delivery: "courier",
      carrier: "post",
    });
  });

  it("чужой заказ → 404", async () => {
    const created = await create(orderBody({ userId: "user-1" }));
    const response = await patch(created.order?.id ?? "", {
      userId: "user-2",
      delivery: "pickup",
    });
    expect(response.status).toBe(404);
  });

  it("отгруженный заказ → 409", async () => {
    const created = await create(orderBody({ userId: "user-1" }));
    const id = created.order?.id ?? "";
    await db.order.update({ where: { id }, data: { status: "shipped" } });
    const response = await patch(id, { userId: "user-1", delivery: "pickup" });
    expect(response.status).toBe(409);
  });
});

describe("GET /api/internal/orders/purchased", () => {
  it("уникальные productId из заказов покупателя", async () => {
    await create(
      orderBody({
        total: 4000,
        items: [
          { productId: 11, name: "Кукла", price: 2000, image: "", quantity: 2, withShipper: false, shipperFee: 0 },
        ],
      }),
    );
    await create(
      orderBody({
        userId: "user-2",
        total: 500,
        items: [
          { productId: 22, name: "Домик", price: 500, image: "", quantity: 1, withShipper: false, shipperFee: 0 },
        ],
      }),
    );

    const response = await GET_PURCHASED(
      signed(`${BASE}/api/internal/orders/purchased?userId=user-1`, "GET"),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ productIds: [11] });
  });
});
