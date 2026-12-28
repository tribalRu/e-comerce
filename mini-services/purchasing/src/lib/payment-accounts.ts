// Платёжные инструменты закупок: карты банков, PayPal-аккаунты, криптокошельки.
// Секреты не хранятся — только название и маска/идентификатор инструмента.

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { conflict, notFound } from "@/lib/errors";
import type { PaymentMethod } from "@/lib/validation";

export type PaymentAccountView = Prisma.PaymentAccountGetPayload<Record<string, never>>;

export interface CreatePaymentAccountInput {
  name: string;
  kind: PaymentMethod;
  cardNetwork?: string;
  accountId?: string;
  currency?: string;
  currencies?: string[];
  isEnabled?: boolean;
  comment?: string;
}

export interface UpdatePaymentAccountInput {
  name?: string;
  kind?: PaymentMethod;
  cardNetwork?: string;
  accountId?: string;
  currency?: string;
  currencies?: string[];
  isEnabled?: boolean;
  comment?: string;
}

function normalizeCurrencyList(list: string[] | undefined, fallback?: string): string {
  const source = list && list.length > 0 ? list : fallback ? [fallback] : ["USD"];
  const normalized = [
    ...new Set(
      source
        .map((value) => value.trim().toUpperCase())
        .filter((value) => /^[A-Z]{3}$/.test(value)),
    ),
  ];
  return (normalized.length > 0 ? normalized : ["USD"]).join(",");
}

export async function listPaymentAccounts(): Promise<PaymentAccountView[]> {
  return db.paymentAccount.findMany({ orderBy: { name: "asc" } });
}

export async function createPaymentAccount(
  input: CreatePaymentAccountInput,
): Promise<PaymentAccountView> {
  const existing = await db.paymentAccount.findUnique({ where: { name: input.name } });
  if (existing) throw conflict("PAYMENT_ACCOUNT_EXISTS", "Инструмент с таким названием уже есть");
  const currencies = normalizeCurrencyList(input.currencies, input.currency);
  const currency = currencies.split(",")[0];
  return db.paymentAccount.create({
    data: {
      name: input.name,
      kind: input.kind,
      cardNetwork: input.kind === "card" ? (input.cardNetwork ?? "") : "",
      accountId: input.accountId ?? "",
      currency,
      currencies,
      isEnabled: input.isEnabled ?? true,
      comment: input.comment ?? "",
    },
  });
}

export async function updatePaymentAccount(
  id: string,
  input: UpdatePaymentAccountInput,
): Promise<PaymentAccountView> {
  const existing = await db.paymentAccount.findUnique({ where: { id } });
  if (!existing) throw notFound("PAYMENT_ACCOUNT_NOT_FOUND", "Платёжный инструмент не найден");

  if (input.name && input.name !== existing.name) {
    const duplicate = await db.paymentAccount.findUnique({ where: { name: input.name } });
    if (duplicate) {
      throw conflict("PAYMENT_ACCOUNT_EXISTS", "Инструмент с таким названием уже есть");
    }
  }

  const nextKind = input.kind ?? existing.kind;
  let nextCurrencies: string | undefined;
  if (input.currencies !== undefined && input.currencies.length > 0) {
    nextCurrencies = normalizeCurrencyList(input.currencies);
  } else if (input.currency !== undefined) {
    nextCurrencies = normalizeCurrencyList([input.currency]);
  } else if (nextKind !== "card" && existing.currencies.includes(",")) {
    nextCurrencies = normalizeCurrencyList([existing.currency]);
  }
  const nextCurrency = nextCurrencies?.split(",")[0];
  const nextCardNetwork =
    nextKind === "card"
      ? input.cardNetwork !== undefined
        ? input.cardNetwork
        : existing.cardNetwork
      : "";

  return db.paymentAccount.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      cardNetwork: nextCardNetwork,
      ...(input.accountId !== undefined ? { accountId: input.accountId } : {}),
      ...(nextCurrencies !== undefined
        ? { currency: nextCurrency, currencies: nextCurrencies }
        : {}),
      ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}),
      ...(input.comment !== undefined ? { comment: input.comment } : {}),
    },
  });
}

export async function deletePaymentAccount(id: string): Promise<void> {
  const existing = await db.paymentAccount.findUnique({ where: { id } });
  if (!existing) throw notFound("PAYMENT_ACCOUNT_NOT_FOUND", "Платёжный инструмент не найден");
  await db.paymentAccount.delete({ where: { id } });
}
