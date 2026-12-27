// Курсы валют закупок: журнал ExchangeRate и правила источника.
//
// unired  — курс Unired на момент пополнения карты;
// freedom — первое пополнение месяца суммой ≤ 25 000 ₽: курс на момент пополнения,
//           все последующие пополнения в том же месяце: курс + 1%;
// manual  — курс, введённый вручную;
// crypto  — курс кошелька криптовалюты на момент пополнения.

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { badRequest } from "@/lib/errors";
import type { ExchangeRateSource } from "@/lib/validation";

export const FREEDOM_MONTHLY_LIMIT_RUB = 25_000;
export const FREEDOM_SURCHARGE = 0.01;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** Курс с надбавкой Freedom Finance +1%. */
export function applyFreedomSurcharge(baseRate: number): number {
  return round4(baseRate * (1 + FREEDOM_SURCHARGE));
}

/** Считается ли пополнение Freedom «последующим» (без льготного курса). */
export function isSubsequentFreedomTopUp(input: {
  existingInMonth: number;
  amountRUB: number;
}): boolean {
  return input.existingInMonth > 0 || input.amountRUB > FREEDOM_MONTHLY_LIMIT_RUB;
}

/** Границы календарного месяца в UTC по дате курса. */
export function monthRange(date: Date): { start: Date; end: Date } {
  return {
    start: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)),
    end: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)),
  };
}

/** Эффективный курс записи: у последующих пополнений Freedom — база + 1%. */
export function effectiveExchangeRate(input: {
  source: ExchangeRateSource;
  rate: number;
  isSubsequent: boolean;
}): number {
  if (input.source === "freedom" && input.isSubsequent) {
    return applyFreedomSurcharge(input.rate);
  }
  return round4(input.rate);
}

export type ExchangeRateRecord = Prisma.ExchangeRateGetPayload<Record<string, never>>;

export async function createExchangeRate(input: {
  source: ExchangeRateSource;
  rate: number;
  date: Date;
  amountRUB?: number;
  comment?: string;
}): Promise<ExchangeRateRecord> {
  let isSubsequent = false;
  if (input.source === "freedom") {
    if (input.amountRUB === undefined) {
      throw badRequest("AMOUNT_REQUIRED", "Для курса Freedom Finance укажите сумму пополнения");
    }
    const { start, end } = monthRange(input.date);
    const existingInMonth = await db.exchangeRate.count({
      where: { source: "freedom", date: { gte: start, lt: end } },
    });
    isSubsequent = isSubsequentFreedomTopUp({ existingInMonth, amountRUB: input.amountRUB });
  }

  const rate = effectiveExchangeRate({ source: input.source, rate: input.rate, isSubsequent });
  return db.exchangeRate.create({
    data: {
      source: input.source,
      rate,
      date: input.date,
      amountRUB: input.amountRUB ?? null,
      isSubsequent,
      comment: input.comment ?? "",
    },
  });
}

export async function listExchangeRates(input?: {
  source?: ExchangeRateSource;
  limit?: number;
}): Promise<ExchangeRateRecord[]> {
  const take = input?.limit && input.limit > 0 ? Math.min(input.limit, 500) : 200;
  return db.exchangeRate.findMany({
    where: input?.source ? { source: input.source } : undefined,
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take,
  });
}

/** Последний зафиксированный курс источника (опционально — не позже даты). */
export async function resolveExchangeRate(
  source: ExchangeRateSource,
  at?: Date,
): Promise<ExchangeRateRecord | null> {
  return db.exchangeRate.findFirst({
    where: { source, ...(at ? { date: { lte: at } } : {}) },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });
}
