// История операций платёжного инструмента объединяет пополнения/корректировки
// баланса и оплаты заказов поставщикам. Здесь — нормализация и фильтрация.

import type { PaymentAccountView } from "@/lib/admin-types";
import { formatAmount, formatRate } from "@/lib/payment-account-ui";

export type PaymentOperationKind = "topup" | "adjustment" | "payment";

export const PAYMENT_OPERATION_LABELS: Record<PaymentOperationKind, string> = {
  topup: "Пополнение",
  adjustment: "Корректировка",
  payment: "Оплата",
};

export interface PaymentHistoryOperation {
  id: string;
  kind: PaymentOperationKind;
  occurredAt: string;
  amount: number;
  currency: string;
  rate: number | null;
  isSubsequent: boolean;
  supplierId: string | null;
  supplierName: string;
  orderNumber: string;
  comment: string;
  transactionId: string;
  isPaypal: boolean;
}

export type PaymentPeriodKind = "all" | "date" | "month" | "year";
export type PaymentOperationFilter = "all" | PaymentOperationKind;
export type PaymentBadgeFilter = "all" | "paypal";

export interface PaymentHistoryFilters {
  search: string;
  kind: PaymentOperationFilter;
  badge: PaymentBadgeFilter;
  periodKind: PaymentPeriodKind;
  date: string;
  month: string;
  year: string;
  supplier: string;
}

export const EMPTY_PAYMENT_HISTORY_FILTERS: PaymentHistoryFilters = {
  search: "",
  kind: "all",
  badge: "all",
  periodKind: "all",
  date: "",
  month: "",
  year: "",
  supplier: "all",
};

export function buildPaymentAccountOperations(
  account: Pick<PaymentAccountView, "transactions" | "payments"> | null,
): PaymentHistoryOperation[] {
  if (!account) return [];
  const transactions: PaymentHistoryOperation[] = (account.transactions ?? []).map(
    (transaction) => ({
      id: `transaction:${transaction.id}`,
      kind: transaction.type === "topup" ? "topup" : "adjustment",
      occurredAt: transaction.occurredAt,
      amount: transaction.amount,
      currency: transaction.currency,
      rate: transaction.rate,
      isSubsequent: transaction.isSubsequent,
      supplierId: null,
      supplierName: "",
      orderNumber: "",
      comment: "",
      transactionId: "",
      isPaypal: false,
    }),
  );
  const payments: PaymentHistoryOperation[] = (account.payments ?? []).map((payment) => ({
    id: `payment:${payment.id}`,
    kind: "payment",
    occurredAt: payment.paidAt,
    amount: -payment.amountUSD,
    currency: payment.purchaseOrder?.currency ?? "USD",
    rate: payment.exchangeRate,
    isSubsequent: false,
    supplierId: payment.purchaseOrder?.supplier?.id ?? null,
    supplierName: payment.purchaseOrder?.supplier?.name ?? "",
    orderNumber: payment.purchaseOrder?.number ?? "",
    comment: payment.comment ?? "",
    transactionId: payment.transactionId ?? "",
    isPaypal: payment.paymentAccount?.kind === "paypal",
  }));
  return [...transactions, ...payments].sort((a, b) =>
    b.occurredAt.localeCompare(a.occurredAt),
  );
}

function ruDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-");
  return year && month && day ? `${day}.${month}.${year}` : "";
}

export function filterPaymentHistoryOperations(
  operations: PaymentHistoryOperation[],
  filters: PaymentHistoryFilters,
): PaymentHistoryOperation[] {
  const query = filters.search.trim().toLowerCase();
  const compactQuery = query.replace(/\s+/g, "");
  return operations.filter((operation) => {
    if (filters.kind !== "all" && operation.kind !== filters.kind) return false;
    if (filters.badge === "paypal" && !operation.isPaypal) return false;
    if (filters.supplier === "none" && operation.supplierId) return false;
    if (
      filters.supplier !== "all" &&
      filters.supplier !== "none" &&
      operation.supplierId !== filters.supplier
    ) {
      return false;
    }
    const day = operation.occurredAt.slice(0, 10);
    if (filters.periodKind === "date" && filters.date && day !== filters.date) return false;
    if (filters.periodKind === "month" && filters.month && day.slice(0, 7) !== filters.month) {
      return false;
    }
    if (filters.periodKind === "year" && filters.year && day.slice(0, 4) !== filters.year) {
      return false;
    }
    if (!query) return true;
    const kindLabel = PAYMENT_OPERATION_LABELS[operation.kind];
    const rateText =
      operation.rate !== null ? `${formatRate(operation.rate)} ₽` : operation.isSubsequent ? "+1%" : "";
    const haystack = [
      day,
      ruDate(operation.occurredAt),
      operation.occurredAt,
      operation.kind,
      kindLabel,
      formatAmount(operation.amount),
      String(operation.amount),
      operation.amount > 0 ? `+${formatAmount(operation.amount)}` : "",
      operation.currency,
      operation.rate !== null ? String(operation.rate) : "",
      rateText,
      operation.isSubsequent ? "+1%" : "",
      operation.supplierName,
      operation.orderNumber,
      operation.comment,
      operation.transactionId,
      operation.isPaypal ? "paypal" : "",
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (haystack.includes(query)) return true;
    return compactQuery.length > 0 && haystack.replace(/\s+/g, "").includes(compactQuery);
  });
}
