// Сквозная нумерация заказов: КМ-000001, КМ-000002, ...
//
// Счётчик Counter обновляется атомарным increment в транзакции создания
// заказа, поэтому два одновременных заказа не получат один номер (плюс
// уникальный индекс Order.number как страховка).
//
// Старые заказы нумеровались случайными шестью цифрами: счётчик стартует
// после максимального существующего номера (сид в миграции), чтобы новый
// номер никогда не совпал со старым.

import type { Prisma } from "@prisma/client";

const COUNTER_NAME = "order";
const PREFIX = "КМ-";

export function formatOrderNumber(value: number): string {
  return `${PREFIX}${String(value).padStart(6, "0")}`;
}

/** Максимальный числовой суффикс среди номеров вида КМ-<цифры>. */
export function maxOrderNumberValue(numbers: string[]): number {
  let max = 0;
  for (const number of numbers) {
    const match = /^КМ-(\d+)$/u.exec(number.trim());
    if (match) max = Math.max(max, Number.parseInt(match[1], 10));
  }
  return max;
}

/**
 * Следующий номер заказа. Вызывать внутри транзакции создания Order:
 * increment счётчика и вставка заказа должны быть атомарны.
 */
export async function nextOrderNumber(tx: Prisma.TransactionClient): Promise<string> {
  const counter = await tx.counter.findUnique({ where: { name: COUNTER_NAME } });
  if (!counter) {
    // Счётчика нет (старая БД без сида): продолжаем после максимального номера
    const rows = await tx.order.findMany({ select: { number: true } });
    const initial = maxOrderNumberValue(rows.map((row) => row.number)) + 1;
    const created = await tx.counter.create({
      data: { name: COUNTER_NAME, value: initial },
    });
    return formatOrderNumber(created.value);
  }
  const updated = await tx.counter.update({
    where: { name: COUNTER_NAME },
    data: { value: { increment: 1 } },
  });
  return formatOrderNumber(updated.value);
}
