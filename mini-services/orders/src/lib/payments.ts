// Учёт платежей по заказу: каждая оплата - запись журнала (инвойс),
// paidAmount заказа всегда равен сумме записей.

import { db } from "@/lib/db";

export interface RecordedPayment {
  id: string;
  orderId: string;
  sequence: number;
  amount: number;
  kind: string;
  bank: string;
  comment: string;
  createdAt: Date;
}

/**
 * Записать оплату в журнал заказа. Отрицательная сумма - сторно ошибки.
 * Возвращает запись и обновлённый заказ, либо null, если заказа нет.
 */
export async function recordPayment(input: {
  orderId: string;
  amount: number;
  kind?: string;
  // Название банка из справочника (строка-снимок, не FK)
  bank?: string;
  comment?: string;
  // Дата совершения платежа: ручной ввод исторических данных (по умолчанию now)
  createdAt?: Date;
}): Promise<{ payment: RecordedPayment; paidAmount: number } | null> {
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: input.orderId },
      select: { id: true, paymentSeq: true },
    });
    if (!order) return null;

    const last = await tx.payment.aggregate({
      where: { orderId: input.orderId },
      _max: { sequence: true },
    });
    // Номера не переиспользуются: учитываем и удалённые (paymentSeq заказа)
    const sequence = Math.max(order.paymentSeq, last._max.sequence ?? 0) + 1;
    const payment = await tx.payment.create({
      data: {
        orderId: input.orderId,
        sequence,
        amount: input.amount,
        kind: input.kind ?? "manual",
        bank: input.bank ?? "",
        comment: input.comment ?? "",
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      },
    });
    const sum = await tx.payment.aggregate({
      where: { orderId: input.orderId },
      _sum: { amount: true },
    });
    const paidAmount = sum._sum.amount ?? 0;
    await tx.order.update({
      where: { id: input.orderId },
      data: { paidAmount, paymentSeq: sequence },
    });
    return { payment, paidAmount };
  });
}

/**
 * Изменить запись журнала (сумма, тип, банк, комментарий, дата) без
 * уведомления покупателя. Пересчитывает paidAmount заказа.
 * null - заказ или платёж не найдены.
 */
export async function updatePayment(input: {
  orderId: string;
  paymentId: string;
  amount: number;
  kind?: string;
  bank?: string;
  comment?: string;
  createdAt?: Date;
}): Promise<RecordedPayment | null> {
  return db.$transaction(async (tx) => {
    const existing = await tx.payment.findFirst({
      where: { id: input.paymentId, orderId: input.orderId },
      select: { id: true },
    });
    if (!existing) return null;

    const payment = await tx.payment.update({
      where: { id: input.paymentId },
      data: {
        amount: input.amount,
        ...(input.kind !== undefined ? { kind: input.kind } : {}),
        ...(input.bank !== undefined ? { bank: input.bank } : {}),
        ...(input.comment !== undefined ? { comment: input.comment } : {}),
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      },
    });
    const sum = await tx.payment.aggregate({
      where: { orderId: input.orderId },
      _sum: { amount: true },
    });
    await tx.order.update({
      where: { id: input.orderId },
      data: { paidAmount: sum._sum.amount ?? 0 },
    });
    return payment;
  });
}

/**
 * Удалить запись журнала без уведомления покупателя и пересчитать paidAmount.
 * true - запись удалена; false - заказ/платёж не найдены.
 */
export async function deletePayment(input: {
  orderId: string;
  paymentId: string;
}): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const removed = await tx.payment.deleteMany({
      where: { id: input.paymentId, orderId: input.orderId },
    });
    if (removed.count === 0) return false;
    const sum = await tx.payment.aggregate({
      where: { orderId: input.orderId },
      _sum: { amount: true },
    });
    await tx.order.update({
      where: { id: input.orderId },
      data: { paidAmount: sum._sum.amount ?? 0 },
    });
    return true;
  });
}
