// Сквозная нумерация заказов поставщику: ЗК-000001, ЗК-000002, ...
// Счётчик Counter обновляется атомарным increment внутри транзакции создания.

import type { Prisma } from "@/generated/prisma";

const COUNTER_NAME = "purchase-order";
const PREFIX = "ЗК-";

export function formatPurchaseOrderNumber(value: number): string {
  return `${PREFIX}${String(value).padStart(6, "0")}`;
}

export function maxPurchaseOrderNumberValue(numbers: string[]): number {
  let max = 0;
  for (const number of numbers) {
    const match = /^ЗК-(\d+)$/u.exec(number.trim());
    if (match) max = Math.max(max, Number.parseInt(match[1], 10));
  }
  return max;
}

export async function nextPurchaseOrderNumber(tx: Prisma.TransactionClient): Promise<string> {
  const counter = await tx.counter.findUnique({ where: { name: COUNTER_NAME } });
  if (!counter) {
    const rows = await tx.purchaseOrder.findMany({ select: { number: true } });
    const initial = maxPurchaseOrderNumberValue(rows.map((row) => row.number)) + 1;
    const created = await tx.counter.create({ data: { name: COUNTER_NAME, value: initial } });
    return formatPurchaseOrderNumber(created.value);
  }
  const updated = await tx.counter.update({
    where: { name: COUNTER_NAME },
    data: { value: { increment: 1 } },
  });
  return formatPurchaseOrderNumber(updated.value);
}
