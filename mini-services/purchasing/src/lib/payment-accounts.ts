// Платёжные инструменты закупок: карты банков, PayPal-аккаунты, криптокошельки.
// Секреты не хранятся — только название и маска/идентификатор инструмента.

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import type { PaymentMethod } from "@/lib/validation";

export type PaymentAccountView = Prisma.PaymentAccountGetPayload<Record<string, never>>;

const ALLOWED_CURRENCY_BY_TYPE: Record<string, readonly string[]> = {
  visa: ["USD", "EUR", "RUB"],
  mastercard: ["USD", "EUR", "RUB"],
  unionpay: ["CNY", "RUB"],
  paypal: ["USD", "RUB"],
  crypto: ["USDT"],
};

function accountTypeKey(kind: string, cardNetwork: string): string {
  return kind === "card" ? cardNetwork : kind;
}

function assertCurrenciesAllowedForType(
  kind: string,
  cardNetwork: string,
  currencies: string,
): void {
  const allowed = ALLOWED_CURRENCY_BY_TYPE[accountTypeKey(kind, cardNetwork)];
  if (!allowed) return;
  const list = currencies.split(",").filter(Boolean);
  if (list.some((code) => !allowed.includes(code))) {
    throw badRequest(
      "PAYMENT_CURRENCY_NOT_ALLOWED",
      "Валюта не поддерживается для выбранного типа инструмента",
    );
  }
}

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
  const fallbackList = fallback ? fallback.split(",") : [];
  const source = list && list.length > 0 ? list : fallbackList;
  const normalized = [
    ...new Set(
      source
        .map((value) => value.trim().toUpperCase())
        .filter((value) => /^(?:[A-Z]{3}|USDT)$/.test(value)),
    ),
  ];
  return normalized.join(",");
}

export async function listPaymentAccounts(): Promise<PaymentAccountView[]> {
  return db.paymentAccount.findMany({ orderBy: { name: "asc" } });
}

export async function createPaymentAccount(
  input: CreatePaymentAccountInput,
): Promise<PaymentAccountView> {
  const existing = await db.paymentAccount.findUnique({ where: { name: input.name } });
  if (existing) throw conflict("PAYMENT_ACCOUNT_EXISTS", "Инструмент с таким названием уже есть");
  const cardNetwork = input.kind === "card" ? (input.cardNetwork ?? "") : "";
  const defaultCurrency =
    ALLOWED_CURRENCY_BY_TYPE[accountTypeKey(input.kind, cardNetwork)]?.[0] ?? "USD";
  const currencies = normalizeCurrencyList(
    input.currencies,
    input.currency ?? defaultCurrency,
  );
  assertCurrenciesAllowedForType(input.kind, cardNetwork, currencies);
  const currency = currencies.split(",")[0] || "USD";
  return db.paymentAccount.create({
    data: {
      name: input.name,
      kind: input.kind,
      cardNetwork,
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
  const nextCardNetwork =
    nextKind === "card"
      ? input.cardNetwork !== undefined
        ? input.cardNetwork
        : existing.cardNetwork
      : "";
  const typeChanged =
    nextKind !== existing.kind || nextCardNetwork !== existing.cardNetwork;

  let nextCurrencies: string | undefined;
  if (input.currencies !== undefined && input.currencies.length > 0) {
    nextCurrencies = normalizeCurrencyList(input.currencies);
  } else if (input.currency !== undefined) {
    nextCurrencies = normalizeCurrencyList([input.currency]);
  } else if (typeChanged) {
    const existingList = normalizeCurrencyList(
      undefined,
      existing.currencies || existing.currency,
    )
      .split(",")
      .filter(Boolean);
    const allowed = ALLOWED_CURRENCY_BY_TYPE[accountTypeKey(nextKind, nextCardNetwork)];
    if (allowed) {
      const kept = existingList.filter((code) => allowed.includes(code));
      nextCurrencies = normalizeCurrencyList(kept.length > 0 ? kept : [allowed[0]]);
    } else {
      nextCurrencies = normalizeCurrencyList(
        existingList.length > 0 ? [existingList[0]] : undefined,
        "USD",
      );
    }
  }

  const effectiveCurrencies =
    nextCurrencies ??
    normalizeCurrencyList(undefined, existing.currencies || existing.currency);
  assertCurrenciesAllowedForType(nextKind, nextCardNetwork, effectiveCurrencies);
  const nextCurrency = nextCurrencies?.split(",")[0];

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
