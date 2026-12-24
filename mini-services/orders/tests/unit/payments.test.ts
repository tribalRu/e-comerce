import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deletePayment, recordPayment, updatePayment } from "@/lib/payments";

beforeEach(async () => {
  await db.payment.deleteMany();
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
});

async function createOrder() {
  return db.order.create({
    data: {
      number: `КМ-9${Math.floor(Math.random() * 1e6)}`,
      cartId: "payments",
      customerName: "Иван",
      phone: "1",
      total: 1000,
    },
  });
}

describe("recordPayment", () => {
  it("пишет журнал и держит paidAmount = сумме", async () => {
    const order = await createOrder();
    const first = await recordPayment({ orderId: order.id, amount: 300, kind: "prepayment" });
    const second = await recordPayment({ orderId: order.id, amount: 200 });
    expect(first?.payment.sequence).toBe(1);
    expect(second?.payment.sequence).toBe(2);
    expect(second?.paidAmount).toBe(500);
    expect((await db.order.findUnique({ where: { id: order.id } }))?.paidAmount).toBe(500);
  });

  it("сторно уменьшает оплаченное", async () => {
    const order = await createOrder();
    await recordPayment({ orderId: order.id, amount: 300 });
    const reversed = await recordPayment({ orderId: order.id, amount: -300, comment: "ошибка" });
    expect(reversed?.paidAmount).toBe(0);
  });

  it("несуществующий заказ → null", async () => {
    expect(await recordPayment({ orderId: "missing", amount: 100 })).toBeNull();
  });

  it("историческая дата платежа сохраняется вместо текущей", async () => {
    const order = await createOrder();
    const paidAt = new Date("2025-11-03T10:15:00.000Z");
    const result = await recordPayment({ orderId: order.id, amount: 100, createdAt: paidAt });
    expect(result?.payment.createdAt).toEqual(paidAt);
    const stored = await db.payment.findUnique({ where: { id: result!.payment.id } });
    expect(stored?.createdAt).toEqual(paidAt);
  });

  it("банк платежа сохраняется в журнале", async () => {
    const order = await createOrder();
    const result = await recordPayment({ orderId: order.id, amount: 100, bank: "Сбербанк" });
    expect(result?.payment.bank).toBe("Сбербанк");
    const stored = await db.payment.findUnique({ where: { id: result!.payment.id } });
    expect(stored?.bank).toBe("Сбербанк");
  });

  it("изменение записи пересчитывает paidAmount и не трогает sequence", async () => {
    const order = await createOrder();
    const first = await recordPayment({ orderId: order.id, amount: 300 });
    const second = await recordPayment({ orderId: order.id, amount: 200 });
    const updated = await updatePayment({
      orderId: order.id,
      paymentId: first!.payment.id,
      amount: 500,
      bank: "ВТБ",
      comment: "исправлено",
    });
    expect(updated?.sequence).toBe(1);
    expect(updated?.amount).toBe(500);
    expect(updated?.bank).toBe("ВТБ");
    expect((await db.order.findUnique({ where: { id: order.id } }))?.paidAmount).toBe(700);
    // Чужой заказ или несуществующий платёж - null
    expect(
      await updatePayment({ orderId: "other", paymentId: second!.payment.id, amount: 1 }),
    ).toBeNull();
  });

  it("удаление записи пересчитывает paidAmount", async () => {
    const order = await createOrder();
    const first = await recordPayment({ orderId: order.id, amount: 300 });
    await recordPayment({ orderId: order.id, amount: 200 });
    expect(await deletePayment({ orderId: order.id, paymentId: first!.payment.id })).toBe(true);
    expect((await db.order.findUnique({ where: { id: order.id } }))?.paidAmount).toBe(200);
    expect(await db.payment.count({ where: { orderId: order.id } })).toBe(1);
    expect(await deletePayment({ orderId: order.id, paymentId: first!.payment.id })).toBe(false);
  });

  it("номер удалённого инвойса не переиспользуется", async () => {
    const order = await createOrder();
    await recordPayment({ orderId: order.id, amount: 100 });
    const second = await recordPayment({ orderId: order.id, amount: 100 });
    expect(second?.payment.sequence).toBe(2);
    expect(await deletePayment({ orderId: order.id, paymentId: second!.payment.id })).toBe(true);
    const third = await recordPayment({ orderId: order.id, amount: 100 });
    expect(third?.payment.sequence).toBe(3);
    // Даже если удалить все платежи, следующий номер продолжает счёт
    await deletePayment({ orderId: order.id, paymentId: third!.payment.id });
    const remaining = await db.payment.findMany({ where: { orderId: order.id } });
    for (const payment of remaining) {
      await deletePayment({ orderId: order.id, paymentId: payment.id });
    }
    const fourth = await recordPayment({ orderId: order.id, amount: 100 });
    expect(fourth?.payment.sequence).toBe(4);
  });
});
