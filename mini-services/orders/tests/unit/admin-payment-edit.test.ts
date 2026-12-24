import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { recordPayment } from "@/lib/payments";
import { DELETE, PATCH } from "@/app/api/admin/orders/[id]/payments/[paymentId]/route";

const ORIGIN = "http://127.0.0.1:3002";
const COOKIE_HEADERS = { cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}` };
const MUTATION_HEADERS = {
  origin: ORIGIN,
  host: "127.0.0.1:3002",
  "content-type": "application/json",
  ...COOKIE_HEADERS,
};

beforeEach(async () => {
  await db.payment.deleteMany();
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
});

async function setup() {
  const order = await db.order.create({
    data: {
      number: `КМ-5${Math.floor(Math.random() * 1e6)}`,
      cartId: "payment-edit",
      customerName: "Иван",
      phone: "1",
      total: 1000,
    },
  });
  const first = await recordPayment({ orderId: order.id, amount: 300, bank: "Сбербанк" });
  await recordPayment({ orderId: order.id, amount: 200 });
  return { order, payment: first!.payment };
}

function patchRequest(orderId: string, paymentId: string, body: unknown) {
  return new NextRequest(`${ORIGIN}/api/admin/orders/${orderId}/payments/${paymentId}`, {
    method: "PATCH",
    headers: MUTATION_HEADERS,
    body: JSON.stringify(body),
  });
}

describe("редактирование и удаление платежей", () => {
  it("PATCH меняет запись и возвращает заказ с пересчитанным paidAmount", async () => {
    const { order, payment } = await setup();
    const response = await PATCH(
      patchRequest(order.id, payment.id, {
        amount: 450,
        kind: "manual",
        bank: "Т-Банк",
        comment: "исправление",
        createdAt: "2025-11-03T10:15:00.000Z",
      }),
      { params: Promise.resolve({ id: order.id, paymentId: payment.id }) },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      order: { paidAmount: number; payments: { id: string; amount: number; bank: string }[] };
    };
    expect(body.order.paidAmount).toBe(650);
    const edited = body.order.payments.find((item) => item.id === payment.id);
    expect(edited).toMatchObject({ amount: 450, bank: "Т-Банк" });
  });

  it("PATCH: нулевая сумма → 400, чужой платёж → 404, без cookie → 401", async () => {
    const { order, payment } = await setup();
    const params = { params: Promise.resolve({ id: order.id, paymentId: payment.id }) };
    expect(
      (await PATCH(patchRequest(order.id, payment.id, { amount: 0 }), params)).status,
    ).toBe(400);
    expect(
      (
        await PATCH(
          patchRequest(order.id, "missing", { amount: 100 }),
          { params: Promise.resolve({ id: order.id, paymentId: "missing" }) },
        )
      ).status,
    ).toBe(404);
    const noCookie = new NextRequest(`${ORIGIN}/api/admin/orders/${order.id}/payments/${payment.id}`, {
      method: "PATCH",
      headers: {
        ...MUTATION_HEADERS,
        cookie: "",
      },
      body: JSON.stringify({ amount: 100 }),
    });
    expect((await PATCH(noCookie, params)).status).toBe(401);
  });

  it("DELETE убирает запись из журнала и пересчитывает paidAmount", async () => {
    const { order, payment } = await setup();
    const response = await DELETE(
      new NextRequest(`${ORIGIN}/api/admin/orders/${order.id}/payments/${payment.id}`, {
        method: "DELETE",
        headers: MUTATION_HEADERS,
      }),
      { params: Promise.resolve({ id: order.id, paymentId: payment.id }) },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      order: { paidAmount: number; payments: { id: string }[] };
    };
    expect(body.order.paidAmount).toBe(200);
    expect(body.order.payments.map((item) => item.id)).not.toContain(payment.id);
    // Повторное удаление - 404
    const again = await DELETE(
      new NextRequest(`${ORIGIN}/api/admin/orders/${order.id}/payments/${payment.id}`, {
        method: "DELETE",
        headers: MUTATION_HEADERS,
      }),
      { params: Promise.resolve({ id: order.id, paymentId: payment.id }) },
    );
    expect(again.status).toBe(404);
  });
});
