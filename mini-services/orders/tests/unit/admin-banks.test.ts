import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { GET, POST } from "@/app/api/admin/banks/route";
import { DELETE } from "@/app/api/admin/banks/[id]/route";

const ORIGIN = "http://127.0.0.1:3002";
const COOKIE_HEADERS = { cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}` };
const MUTATION_HEADERS = {
  origin: ORIGIN,
  host: "127.0.0.1:3002",
  "content-type": "application/json",
  ...COOKIE_HEADERS,
};

beforeEach(async () => {
  await db.paymentBank.deleteMany();
});

function postRequest(body: unknown, headers: Record<string, string> = MUTATION_HEADERS) {
  return new NextRequest(`${ORIGIN}/api/admin/banks`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("справочник банков", () => {
  it("без cookie → 401, добавление и список с cookie", async () => {
    expect(
      (await GET(new NextRequest(`${ORIGIN}/api/admin/banks`))).status,
    ).toBe(401);
    expect((await POST(postRequest({ name: "Сбербанк" }, { ...MUTATION_HEADERS, cookie: "" }))).status).toBe(401);

    const added = await POST(postRequest({ name: " Сбербанк " }));
    expect(added.status).toBe(200);
    const addedSecond = await POST(postRequest({ name: "Альфа-Банк" }));
    expect(addedSecond.status).toBe(200);
    expect((await addedSecond.json()).banks.map((bank: { name: string }) => bank.name)).toEqual([
      "Альфа-Банк",
      "Сбербанк",
    ]);

    const duplicate = await POST(postRequest({ name: "Сбербанк" }));
    expect(duplicate.status).toBe(409);

    const empty = await POST(postRequest({ name: "   " }));
    expect(empty.status).toBe(400);

    const list = await GET(new NextRequest(`${ORIGIN}/api/admin/banks`, { headers: COOKIE_HEADERS }));
    expect((await list.json()).banks).toHaveLength(2);
  });

  it("удаление банка не трогает уже записанные платежи", async () => {
    const created = await POST(postRequest({ name: "Т-Банк" }));
    const bank = (await created.json()).banks[0] as { id: string; name: string };
    const order = await db.order.create({
      data: {
        number: "КМ-600001",
        cartId: "banks-test",
        customerName: "Иван",
        phone: "1",
        total: 100,
      },
    });
    await db.payment.create({
      data: { orderId: order.id, sequence: 1, amount: 100, bank: "Т-Банк" },
    });

    const removed = await DELETE(
      new NextRequest(`${ORIGIN}/api/admin/banks/${bank.id}`, {
        method: "DELETE",
        headers: MUTATION_HEADERS,
      }),
      { params: Promise.resolve({ id: bank.id }) },
    );
    expect(removed.status).toBe(200);
    expect((await removed.json()).banks).toEqual([]);
    const payment = await db.payment.findFirst({ where: { orderId: order.id } });
    expect(payment?.bank).toBe("Т-Банк");
  });
});
