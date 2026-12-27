import { createHash, createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { GET as HEALTH } from "@/app/api/health/route";
import { GET as GET_SUPPLIERS, POST as POST_SUPPLIER } from "@/app/api/purchasing/suppliers/route";
import { POST as POST_WAREHOUSE } from "@/app/api/purchasing/warehouses/route";
import { GET as GET_STOCK, POST as POST_STOCK } from "@/app/api/purchasing/stock/route";
import { GET as GET_ORDERS, POST as POST_ORDER } from "@/app/api/purchasing/orders/route";
import { GET as GET_ORDER } from "@/app/api/purchasing/orders/[id]/route";
import { POST as POST_STATUS } from "@/app/api/purchasing/orders/[id]/status/route";
import { POST as POST_PAYMENT } from "@/app/api/purchasing/orders/[id]/payments/route";
import { POST as POST_RECEIVE } from "@/app/api/purchasing/orders/[id]/receive/route";
import { POST as POST_TRACK } from "@/app/api/purchasing/orders/[id]/track/route";
import { GET as GET_SHIPMENT } from "@/app/api/purchasing/orders/[id]/shipment/route";

const SECRET = process.env.INTERNAL_API_SECRET as string;
const BASE = "http://127.0.0.1:3003";

function signed(
  url: string,
  method: string,
  body = "",
  options: { timestamp?: string; signature?: string } = {},
): NextRequest {
  const timestamp = options.timestamp ?? String(Math.floor(Date.now() / 1000));
  const { pathname, search } = new URL(url);
  const hash = createHash("sha256").update(body).digest("hex");
  const signature =
    options.signature ??
    createHmac("sha256", SECRET)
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

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

beforeEach(async () => {
  await db.stockTransaction.deleteMany();
  await db.stock.deleteMany();
  await db.payment.deleteMany();
  await db.shipment.deleteMany();
  await db.purchaseOrderItem.deleteMany();
  await db.purchaseOrder.deleteMany();
  await db.counter.deleteMany();
  await db.supplierAddress.deleteMany();
  await db.supplier.deleteMany();
  await db.warehouse.deleteMany();
});

describe("health", () => {
  it("GET /api/health → 200 { ok: true }", async () => {
    const response = await HEALTH();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
});

describe("HMAC-подпись", () => {
  it("без подписи → 401, подменённая подпись → 401, просроченный timestamp → 401", async () => {
    const unsigned = await GET_SUPPLIERS(new NextRequest(`${BASE}/api/purchasing/suppliers`));
    expect(unsigned.status).toBe(401);

    const tampered = await POST_SUPPLIER(
      signed(`${BASE}/api/purchasing/suppliers`, "POST", JSON.stringify({ name: "A", country: "US" }), {
        signature: "a".repeat(64),
      }),
    );
    expect(tampered.status).toBe(401);

    const stale = await GET_SUPPLIERS(
      signed(`${BASE}/api/purchasing/suppliers`, "GET", "", {
        timestamp: String(Math.floor(Date.now() / 1000) - 3600),
      }),
    );
    expect(stale.status).toBe(401);
  });

  it("корректная подпись POST и GET работает", async () => {
    const created = await POST_SUPPLIER(
      signed(
        `${BASE}/api/purchasing/suppliers`,
        "POST",
        JSON.stringify({ name: "Amazon", country: "US" }),
      ),
    );
    expect(created.status).toBe(201);
    const list = await GET_SUPPLIERS(signed(`${BASE}/api/purchasing/suppliers`, "GET"));
    expect(list.status).toBe(200);
    expect(await readJson<{ suppliers: unknown[] }>(list)).toMatchObject({
      suppliers: [{ name: "Amazon" }],
    });
  });

  it("невалидное тело → 400 INVALID_BODY", async () => {
    const response = await POST_SUPPLIER(
      signed(`${BASE}/api/purchasing/suppliers`, "POST", JSON.stringify({ name: "" })),
    );
    expect(response.status).toBe(400);
    expect(await readJson<{ error: { code: string } }>(response)).toMatchObject({
      error: { code: "INVALID_BODY" },
    });
  });
});

describe("полный цикл закупки через внутренний API", () => {
  it("склад → остаток → заказ → статус → платёж → приёмка → отправка", async () => {
    const supplierResponse = await POST_SUPPLIER(
      signed(
        `${BASE}/api/purchasing/suppliers`,
        "POST",
        JSON.stringify({ name: "Amazon", country: "US" }),
      ),
    );
    const supplier = (await readJson<{ supplier: { id: string } }>(supplierResponse)).supplier;

    const warehouseResponse = await POST_WAREHOUSE(
      signed(
        `${BASE}/api/purchasing/warehouses`,
        "POST",
        JSON.stringify({ name: "Склад Магазина", kind: "store", country: "RU", address: "Москва" }),
      ),
    );
    const warehouse = (await readJson<{ warehouse: { id: string } }>(warehouseResponse)).warehouse;

    // Остаток до приёмки: товар ещё не учитывается
    const beforeStock = await GET_STOCK(
      signed(`${BASE}/api/purchasing/stock?productId=15`, "GET"),
    );
    expect(beforeStock.status).toBe(200);
    expect(await beforeStock.json()).toMatchObject({ productId: 15, tracked: false, available: 0 });

    const orderResponse = await POST_ORDER(
      signed(
        `${BASE}/api/purchasing/orders`,
        "POST",
        JSON.stringify({
          supplierId: supplier.id,
          warehouseId: warehouse.id,
          idempotencyKey: "api-flow-key-1",
          shippingUSD: 10,
          exchangeRate: 90,
          exchangeRateSource: "manual",
          userId: "user-7",
          orderNumber: "КМ-000777",
          items: [
            { productId: 15, name: "Кукла", quantity: 2, unitUSD: 100, sourceCodes: '{"upc":"012345678901"}' },
          ],
        }),
      ),
    );
    expect(orderResponse.status).toBe(201);
    const created = await readJson<{ order: { id: string; number: string; totalUSD: number } }>(
      orderResponse,
    );
    expect(created.order.number).toBe("ЗК-000001");
    expect(created.order.totalUSD).toBe(210);

    // Повтор с тем же ключом — 200 и тот же заказ
    const repeated = await POST_ORDER(
      signed(
        `${BASE}/api/purchasing/orders`,
        "POST",
        JSON.stringify({
          supplierId: supplier.id,
          warehouseId: warehouse.id,
          idempotencyKey: "api-flow-key-1",
          items: [{ productId: 15, name: "Кукла", quantity: 2, unitUSD: 100 }],
        }),
      ),
    );
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toMatchObject({ repeated: true, order: { id: created.order.id } });

    const detail = await GET_ORDER(
      signed(`${BASE}/api/purchasing/orders/${created.order.id}`, "GET"),
      { params: Promise.resolve({ id: created.order.id }) },
    );
    expect(detail.status).toBe(200);

    const statusResponse = await POST_STATUS(
      signed(
        `${BASE}/api/purchasing/orders/${created.order.id}/status`,
        "POST",
        JSON.stringify({ status: "ordered" }),
      ),
      { params: Promise.resolve({ id: created.order.id }) },
    );
    expect(statusResponse.status).toBe(200);
    expect(await statusResponse.json()).toMatchObject({ order: { status: "ordered" } });

    const paymentResponse = await POST_PAYMENT(
      signed(
        `${BASE}/api/purchasing/orders/${created.order.id}/payments`,
        "POST",
        JSON.stringify({
          amountUSD: 210,
          paymentMethod: "card",
          accountName: "Карта",
          accountId: "**** 1234",
          transactionId: "tx-42",
        }),
      ),
      { params: Promise.resolve({ id: created.order.id }) },
    );
    expect(paymentResponse.status).toBe(201);
    expect(await paymentResponse.json()).toMatchObject({
      payment: { amountUSD: 210, amountRUB: 210 * 90 },
      order: { paidUSD: 210 },
    });

    const receiveResponse = await POST_RECEIVE(
      signed(
        `${BASE}/api/purchasing/orders/${created.order.id}/receive`,
        "POST",
        JSON.stringify({ warehouseId: warehouse.id, note: "Принято" }),
      ),
      { params: Promise.resolve({ id: created.order.id }) },
    );
    expect(receiveResponse.status).toBe(200);
    expect(await receiveResponse.json()).toMatchObject({
      order: { status: "received", items: [{ receivedQuantity: 2 }] },
    });

    const afterStock = await GET_STOCK(
      signed(`${BASE}/api/purchasing/stock?productId=15`, "GET"),
    );
    expect(await afterStock.json()).toMatchObject({ tracked: true, available: 2 });

    const trackResponse = await POST_TRACK(
      signed(
        `${BASE}/api/purchasing/orders/${created.order.id}/track`,
        "POST",
        JSON.stringify({ type: "supplier", trackNumber: "TRK-9", status: "in_transit" }),
      ),
      { params: Promise.resolve({ id: created.order.id }) },
    );
    expect(trackResponse.status).toBe(200);

    const shipmentResponse = await GET_SHIPMENT(
      signed(`${BASE}/api/purchasing/orders/${created.order.id}/shipment`, "GET"),
      { params: Promise.resolve({ id: created.order.id }) },
    );
    expect(await shipmentResponse.json()).toMatchObject({
      shipments: [{ trackNumber: "TRK-9", type: "supplier" }],
    });

    const listResponse = await GET_ORDERS(
      signed(`${BASE}/api/purchasing/orders?status=received&userId=user-7`, "GET"),
    );
    expect(listResponse.status).toBe(200);
    expect(await readJson<{ orders: unknown[] }>(listResponse)).toMatchObject({
      orders: [{ id: created.order.id }],
    });

    // Неверный статус в фильтре
    const badStatus = await GET_ORDERS(
      signed(`${BASE}/api/purchasing/orders?status=unknown`, "GET"),
    );
    expect(badStatus.status).toBe(400);

    // Остаток: ручная настройка и сводка
    const setStock = await POST_STOCK(
      signed(
        `${BASE}/api/purchasing/stock`,
        "POST",
        JSON.stringify({ productId: 15, warehouseId: warehouse.id, quantity: 5 }),
      ),
    );
    expect(setStock.status).toBe(200);
    const summary = await GET_STOCK(signed(`${BASE}/api/purchasing/stock?productId=15`, "GET"));
    expect(await summary.json()).toMatchObject({ productId: 15, tracked: true, available: 5 });
  });
});
