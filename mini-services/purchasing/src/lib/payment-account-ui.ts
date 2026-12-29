// Общие UI-хелперы платёжных инструментов: тип, маска реквизитов, валюты,
// референсная/пользовательская картинка пластиковой карты.

import type { PaymentAccountView } from "@/lib/admin-types";
import {
  PAYMENT_ACCOUNT_TYPES,
  PAYMENT_ACCOUNT_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  type PaymentAccountType,
} from "@/lib/purchase-ui";

export function accountTypeOf(account: { kind: string; cardNetwork: string }): string {
  if (account.kind === "card") {
    return (PAYMENT_ACCOUNT_TYPES as readonly string[]).includes(account.cardNetwork)
      ? account.cardNetwork
      : "";
  }
  if (account.kind === "paypal" || account.kind === "crypto") return account.kind;
  return "";
}

export function accountTypeLabel(account: PaymentAccountView): string {
  const type = accountTypeOf(account);
  if (type && type in PAYMENT_ACCOUNT_TYPE_LABELS) {
    return PAYMENT_ACCOUNT_TYPE_LABELS[type as PaymentAccountType];
  }
  return PAYMENT_METHOD_LABELS[account.kind] ?? account.kind;
}

export function accountCurrencies(account: PaymentAccountView): string[] {
  return [
    ...new Set(
      (account.currencies || account.currency)
        .split(",")
        .map((value) => value.trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
}

export function latestTopUpRate(
  account: Pick<PaymentAccountView, "kind" | "currency" | "transactions">,
  orderCurrency: string,
): number | null {
  const currency = orderCurrency.trim().toUpperCase();
  if (!currency || currency === "RUB") return null;
  const topups = (account.transactions ?? [])
    .filter(
      (transaction) =>
        transaction.type === "topup" &&
        transaction.rate !== null &&
        transaction.rate > 0,
    )
    .sort(
      (left, right) =>
        new Date(right.occurredAt).getTime() - new Date(left.occurredAt).getTime(),
    );
  const direct = topups.find(
    (transaction) => transaction.currency.trim().toUpperCase() === currency,
  );
  if (direct?.rate != null) return direct.rate;
  if (currency === "USD" && account.kind === "crypto") {
    const usdt = topups.find(
      (transaction) => transaction.currency.trim().toUpperCase() === "USDT",
    );
    if (usdt?.rate != null) return usdt.rate;
  }
  return null;
}

export function maskRequisites(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const match = trimmed.match(/(\d{4})(?!.*\d)/);
  return match ? `•••• ${match[1]}` : trimmed;
}

export function formatAmount(value: number): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value);
}

export function formatRate(value: number): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 4 }).format(value);
}

export function referencePaymentCardImage(type: string): string {
  const safe = (PAYMENT_ACCOUNT_TYPES as readonly string[]).includes(type) ? type : "default";
  return `/payment-cards/${safe}.svg`;
}

export function paymentAccountCardImageSrc(
  account: Pick<PaymentAccountView, "id" | "cardImage" | "kind" | "cardNetwork">,
): string {
  if (account.cardImage) {
    return `/api/admin/payment-accounts/${account.id}/image?v=${encodeURIComponent(account.cardImage)}`;
  }
  return referencePaymentCardImage(accountTypeOf(account));
}
