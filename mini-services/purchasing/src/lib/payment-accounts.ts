// Платёжные инструменты закупок: карты банков, PayPal-аккаунты, криптокошельки.
// Секреты не хранятся — только название и маска/идентификатор инструмента.

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { isSubsequentFreedomTopUp, monthRange } from "@/lib/exchange-rates";
import {
  deletePaymentCardImage,
  readPaymentCardImage,
  savePaymentCardImage,
} from "@/lib/payment-card-images";
import type { PaymentMethod } from "@/lib/validation";

export type PaymentAccountView = Prisma.PaymentAccountGetPayload<Record<string, never>>;
export type PaymentAccountTransactionView = Prisma.PaymentAccountTransactionGetPayload<
  Record<string, never>
>;

export interface PaymentAccountBalance {
  currency: string;
  amount: number;
}

const adminAccountsInclude = {
  transactions: {
    orderBy: [{ occurredAt: "desc" as const }, { createdAt: "desc" as const }],
  },
} satisfies Prisma.PaymentAccountInclude;

const historyPaymentInclude = {
  purchaseOrder: {
    select: {
      id: true,
      number: true,
      currency: true,
      supplier: { select: { id: true, name: true } },
    },
  },
  paymentAccount: {
    select: { id: true, name: true, kind: true },
  },
} satisfies Prisma.PaymentInclude;

type PaymentAccountWithTransactions = Prisma.PaymentAccountGetPayload<{
  include: typeof adminAccountsInclude;
}>;

export type PaymentAccountAdminView = PaymentAccountWithTransactions & {
  balances: PaymentAccountBalance[];
};

export type PaymentAccountHistoryAdminView = PaymentAccountWithTransactions & {
  payments: Prisma.PaymentGetPayload<{ include: typeof historyPaymentInclude }>[];
  balances: PaymentAccountBalance[];
};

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

function paymentAccountDuplicateMessage(account: {
  name: string;
  kind: string;
  cardNetwork: string;
  accountId: string;
}): string {
  const cardNetworkLabels: Record<string, string> = {
    visa: "Visa",
    mastercard: "MasterCard",
    unionpay: "UnionPay",
  };
  const kindLabels: Record<string, string> = {
    paypal: "PayPal",
    crypto: "Crypto",
  };
  const typeLabel =
    account.kind === "card"
      ? (cardNetworkLabels[account.cardNetwork] ?? (account.cardNetwork || "Карта"))
      : (kindLabels[account.kind] ?? account.kind);
  const details = [typeLabel, account.accountId].filter(Boolean).join(", ");
  return `Инструмент «${account.name}» уже существует${details ? ` (${details})` : ""}. Укажите другое название.`;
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
  linkedAccountId?: string | null;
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
  linkedAccountId?: string | null;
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
  return db.paymentAccount.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

function paymentBalanceCurrency(
  currencies: string[],
  accountCurrency: string,
  accountKind: string | undefined,
  paymentCurrency: string,
): string {
  const order = paymentCurrency.trim().toUpperCase() || "USD";
  if (currencies.includes(order)) return order;
  if (
    order === "USD" &&
    currencies.includes("USDT") &&
    (accountKind === "crypto" || accountCurrency === "USDT")
  ) {
    return "USDT";
  }
  if (currencies.includes(accountCurrency)) return accountCurrency;
  if (currencies.length === 1) return currencies[0];
  return order;
}

export function calculatePaymentAccountBalances(
  account: { currency: string; currencies: string; kind?: string },
  transactions: Array<{ currency: string; amount: number }>,
  payments: Array<{ amount: number; currency?: string | null }> = [],
): PaymentAccountBalance[] {
  const currencies = [
    ...new Set(
      normalizeCurrencyList(
        undefined,
        account.currencies || account.currency || "USD",
      )
        .split(",")
        .filter(Boolean),
    ),
  ];
  const accountCurrency = (account.currency || "").trim().toUpperCase();
  return currencies.map((currency) => {
    const transactionSum = transactions
      .filter((transaction) => transaction.currency === currency)
      .reduce((total, transaction) => total + transaction.amount, 0);
    const paymentSum = payments
      .filter(
        (payment) =>
          paymentBalanceCurrency(
            currencies,
            accountCurrency,
            account.kind,
            payment.currency ?? "",
          ) === currency,
      )
      .reduce((total, payment) => total + payment.amount, 0);
    return {
      currency,
      amount: Math.round((transactionSum - paymentSum) * 100) / 100,
    };
  });
}

export async function listPaymentAccountsWithTransactions(): Promise<
  PaymentAccountAdminView[]
> {
  const accounts = await db.paymentAccount.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: adminAccountsInclude,
  });
  const [linkedPaypals, payments] = await Promise.all([
    db.paymentAccount.findMany({
      where: { kind: "paypal", linkedAccountId: { not: null } },
      select: { id: true, linkedAccountId: true },
    }),
    db.payment.findMany({
      where: { paymentAccountId: { not: null } },
      select: {
        paymentAccountId: true,
        amountUSD: true,
        purchaseOrder: { select: { currency: true } },
      },
    }),
  ]);
  return accounts.map((account) => {
    const payerIds = new Set<string>([account.id]);
    for (const linked of linkedPaypals) {
      if (linked.linkedAccountId === account.id) payerIds.add(linked.id);
    }
    const accountPayments = payments
      .filter(
        (payment) =>
          payment.paymentAccountId !== null && payerIds.has(payment.paymentAccountId),
      )
      .map((payment) => ({
        amount: payment.amountUSD,
        currency: payment.purchaseOrder?.currency ?? "USD",
      }));
    return {
      ...account,
      balances: calculatePaymentAccountBalances(
        account,
        account.transactions,
        accountPayments,
      ),
    };
  });
}

export async function reorderPaymentAccounts(
  ids: string[],
): Promise<PaymentAccountAdminView[]> {
  const accounts = await db.paymentAccount.findMany({
    select: { id: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const existingIds = new Set(accounts.map((account) => account.id));
  if (ids.some((id) => !existingIds.has(id))) {
    throw badRequest("PAYMENT_ACCOUNT_NOT_FOUND", "Платёжный инструмент не найден");
  }
  const ordered = [...new Set(ids)];
  const rest = accounts.map((account) => account.id).filter((id) => !ordered.includes(id));
  const finalOrder = [...ordered, ...rest];
  await db.$transaction(
    finalOrder.map((id, index) =>
      db.paymentAccount.update({ where: { id }, data: { sortOrder: index } }),
    ),
  );
  return listPaymentAccountsWithTransactions();
}

export async function getPaymentAccountHistory(
  accountId: string,
): Promise<PaymentAccountHistoryAdminView> {
  const account = await db.paymentAccount.findUnique({
    where: { id: accountId },
    include: adminAccountsInclude,
  });
  if (!account) throw notFound("PAYMENT_ACCOUNT_NOT_FOUND", "Платёжный инструмент не найден");

  const linkedPaypals = await db.paymentAccount.findMany({
    where: { linkedAccountId: accountId, kind: "paypal" },
    select: { id: true },
  });
  const payerAccountIds = [accountId, ...linkedPaypals.map((item) => item.id)];
  const payments = await db.payment.findMany({
    where: { paymentAccountId: { in: payerAccountIds } },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
    include: historyPaymentInclude,
  });

  return {
    ...account,
    payments,
    balances: calculatePaymentAccountBalances(
      account,
      account.transactions,
      payments.map((payment) => ({
        amount: payment.amountUSD,
        currency: payment.purchaseOrder?.currency ?? "USD",
      })),
    ),
  };
}

async function resolveLinkedAccountId(
  linkedAccountId: string | null | undefined,
  currentId?: string,
): Promise<string | null> {
  if (linkedAccountId === undefined || linkedAccountId === null) return null;
  const targetId = linkedAccountId.trim();
  if (!targetId) return null;
  if (currentId && targetId === currentId) {
    throw badRequest("PAYMENT_ACCOUNT_LINK_SELF", "Нельзя связать PayPal с самим собой");
  }
  const target = await db.paymentAccount.findUnique({
    where: { id: targetId },
    select: { id: true, kind: true },
  });
  if (!target) {
    throw badRequest("PAYMENT_ACCOUNT_LINK_NOT_FOUND", "Связанная карта не найдена");
  }
  if (target.kind === "crypto") {
    throw badRequest("PAYMENT_ACCOUNT_LINK_CRYPTO", "Нельзя связать PayPal с крипто-инструментом");
  }
  if (target.kind !== "card") {
    throw badRequest(
      "PAYMENT_ACCOUNT_LINK_NOT_CARD",
      "Связанный инструмент должен быть картой Visa, MasterCard или UnionPay",
    );
  }
  return target.id;
}

export interface CreatePaymentAccountTransactionInput {
  type: "topup" | "adjustment";
  amount: number;
  currency: string;
  rate?: number | null;
  occurredAt?: Date;
}

export async function createPaymentAccountTransaction(
  accountId: string,
  input: CreatePaymentAccountTransactionInput,
): Promise<PaymentAccountTransactionView> {
  const account = await db.paymentAccount.findUnique({ where: { id: accountId } });
  if (!account) throw notFound("PAYMENT_ACCOUNT_NOT_FOUND", "Платёжный инструмент не найден");

  const allowedCurrencies = normalizeCurrencyList(
    undefined,
    account.currencies || account.currency || "USD",
  )
    .split(",")
    .filter(Boolean);
  const currency = input.currency.trim().toUpperCase();
  if (!allowedCurrencies.includes(currency)) {
    throw badRequest("PAYMENT_CURRENCY_NOT_ALLOWED", "Валюта не относится к этому инструменту");
  }

  const occurredAt = input.occurredAt ?? new Date();

  if (input.type === "topup") {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw badRequest("INVALID_AMOUNT", "Сумма пополнения должна быть больше нуля");
    }
    let rate: number | null = null;
    let isSubsequent = false;
    if (currency === "RUB") {
      const { start, end } = monthRange(occurredAt);
      const existingInMonth = await db.paymentAccountTransaction.count({
        where: {
          accountId,
          type: "topup",
          currency: "RUB",
          occurredAt: { gte: start, lt: end },
        },
      });
      isSubsequent = isSubsequentFreedomTopUp({
        existingInMonth,
        amountRUB: input.amount,
      });
    } else {
      if (
        input.rate === undefined ||
        input.rate === null ||
        !Number.isFinite(input.rate) ||
        input.rate <= 0
      ) {
        throw badRequest("RATE_REQUIRED", "Укажите курс для пополнения в валюте");
      }
      rate = input.rate;
    }
    return db.paymentAccountTransaction.create({
      data: {
        accountId,
        type: "topup",
        amount: input.amount,
        currency,
        rate,
        isSubsequent,
        occurredAt,
      },
    });
  }

  if (input.type === "adjustment") {
    if (!Number.isFinite(input.amount) || input.amount === 0) {
      throw badRequest("INVALID_AMOUNT", "Сумма корректировки не может быть нулевой");
    }
    return db.paymentAccountTransaction.create({
      data: {
        accountId,
        type: "adjustment",
        amount: input.amount,
        currency,
        rate: null,
        isSubsequent: false,
        occurredAt,
      },
    });
  }

  throw badRequest("INVALID_TRANSACTION_TYPE", "Неизвестный тип операции");
}

export async function createPaymentAccount(
  input: CreatePaymentAccountInput,
): Promise<PaymentAccountView> {
  const existing = await db.paymentAccount.findUnique({ where: { name: input.name } });
  if (existing) {
    throw conflict("PAYMENT_ACCOUNT_EXISTS", paymentAccountDuplicateMessage(existing));
  }
  const cardNetwork = input.kind === "card" ? (input.cardNetwork ?? "") : "";
  const defaultCurrency =
    ALLOWED_CURRENCY_BY_TYPE[accountTypeKey(input.kind, cardNetwork)]?.[0] ?? "USD";
  const currencies = normalizeCurrencyList(
    input.currencies,
    input.currency ?? defaultCurrency,
  );
  assertCurrenciesAllowedForType(input.kind, cardNetwork, currencies);
  const currency = currencies.split(",")[0] || "USD";
  const linkedAccountId =
    input.kind === "paypal" ? await resolveLinkedAccountId(input.linkedAccountId) : null;
  const lastAccount = await db.paymentAccount.findFirst({
    orderBy: [{ sortOrder: "desc" }],
    select: { sortOrder: true },
  });
  return db.paymentAccount.create({
    data: {
      name: input.name,
      kind: input.kind,
      cardNetwork,
      accountId: input.accountId ?? "",
      currency,
      currencies,
      linkedAccountId,
      isEnabled: input.isEnabled ?? true,
      comment: input.comment ?? "",
      sortOrder: (lastAccount?.sortOrder ?? -1) + 1,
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
      throw conflict("PAYMENT_ACCOUNT_EXISTS", paymentAccountDuplicateMessage(duplicate));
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

  const linkedInput =
    input.linkedAccountId !== undefined ? input.linkedAccountId : existing.linkedAccountId;
  const nextLinkedAccountId =
    nextKind === "paypal" ? await resolveLinkedAccountId(linkedInput, id) : null;

  const updated = await db.paymentAccount.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      cardNetwork: nextCardNetwork,
      ...(input.accountId !== undefined ? { accountId: input.accountId } : {}),
      ...(nextCurrencies !== undefined
        ? { currency: nextCurrency, currencies: nextCurrencies }
        : {}),
      linkedAccountId: nextLinkedAccountId,
      ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}),
      ...(input.comment !== undefined ? { comment: input.comment } : {}),
    },
  });

  if (nextKind !== "card") {
    await db.paymentAccount.updateMany({
      where: { linkedAccountId: id },
      data: { linkedAccountId: null },
    });
  }

  return updated;
}

export async function setPaymentAccountImage(
  accountId: string,
  file: File,
): Promise<PaymentAccountView> {
  const existing = await db.paymentAccount.findUnique({ where: { id: accountId } });
  if (!existing) throw notFound("PAYMENT_ACCOUNT_NOT_FOUND", "Платёжный инструмент не найден");
  const filename = await savePaymentCardImage(accountId, file);
  try {
    const updated = await db.paymentAccount.update({
      where: { id: accountId },
      data: { cardImage: filename },
    });
    if (existing.cardImage) await deletePaymentCardImage(existing.cardImage);
    return updated;
  } catch (error) {
    await deletePaymentCardImage(filename);
    throw error;
  }
}

export async function clearPaymentAccountImage(
  accountId: string,
): Promise<PaymentAccountView> {
  const existing = await db.paymentAccount.findUnique({ where: { id: accountId } });
  if (!existing) throw notFound("PAYMENT_ACCOUNT_NOT_FOUND", "Платёжный инструмент не найден");
  const updated = await db.paymentAccount.update({
    where: { id: accountId },
    data: { cardImage: "" },
  });
  if (existing.cardImage) await deletePaymentCardImage(existing.cardImage);
  return updated;
}

export async function getPaymentAccountImage(
  accountId: string,
): Promise<{ bytes: Buffer; contentType: string } | null> {
  const account = await db.paymentAccount.findUnique({
    where: { id: accountId },
    select: { cardImage: true },
  });
  if (!account?.cardImage) return null;
  return readPaymentCardImage(account.cardImage);
}

export async function deletePaymentAccount(id: string): Promise<void> {
  const existing = await db.paymentAccount.findUnique({ where: { id } });
  if (!existing) throw notFound("PAYMENT_ACCOUNT_NOT_FOUND", "Платёжный инструмент не найден");
  await db.paymentAccount.delete({ where: { id } });
  if (existing.cardImage) await deletePaymentCardImage(existing.cardImage);
}
