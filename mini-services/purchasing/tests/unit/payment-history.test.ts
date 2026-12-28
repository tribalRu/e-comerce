import { describe, expect, it } from "vitest";
import {
  EMPTY_PAYMENT_HISTORY_FILTERS,
  buildPaymentAccountOperations,
  filterPaymentHistoryOperations,
} from "@/lib/payment-history";
import type { PaymentAccountView } from "@/lib/admin-types";

const account = {
  transactions: [
    {
      id: "tx-usd",
      accountId: "acc",
      type: "topup",
      amount: 100,
      currency: "USD",
      rate: 92.5,
      isSubsequent: false,
      occurredAt: "2026-12-10T10:00:00.000Z",
      createdAt: "2026-12-10T10:00:00.000Z",
    },
    {
      id: "tx-rub",
      accountId: "acc",
      type: "adjustment",
      amount: -25000,
      currency: "RUB",
      rate: null,
      isSubsequent: false,
      occurredAt: "2026-12-11T10:00:00.000Z",
      createdAt: "2026-12-11T10:00:00.000Z",
    },
  ],
  payments: [
    {
      id: "pay-1",
      purchaseOrderId: "order-1",
      amountUSD: 150,
      exchangeRate: 90,
      exchangeRateSource: "manual",
      amountRUB: 13500,
      paymentMethod: "card",
      accountName: "History Card",
      accountId: "**** 1234",
      paymentAccountId: "acc",
      transactionId: "tx-1",
      paidAt: "2026-11-20T10:00:00.000Z",
      comment: "Оплата заказа",
      createdAt: "2026-11-20T10:00:00.000Z",
      purchaseOrder: {
        id: "order-1",
        number: "ЗК-000123",
        supplier: { id: "sup-1", name: "Amazon" },
      },
    },
  ],
} as PaymentAccountView;

describe("история операций платёжного инструмента", () => {
  const operations = buildPaymentAccountOperations(account);

  it("объединяет пополнение, корректировку и оплату заказа по дате", () => {
    expect(operations.map((operation) => operation.kind)).toEqual([
      "adjustment",
      "topup",
      "payment",
    ]);
    expect(operations.find((operation) => operation.kind === "payment")).toMatchObject({
      amount: -150,
      currency: "USD",
      supplierName: "Amazon",
      orderNumber: "ЗК-000123",
      rate: 90,
    });
  });

  it("фильтрует по типу операции, дате, месяцу, году и поставщику", () => {
    const filter = (overrides: Partial<typeof EMPTY_PAYMENT_HISTORY_FILTERS>) =>
      filterPaymentHistoryOperations(operations, {
        ...EMPTY_PAYMENT_HISTORY_FILTERS,
        ...overrides,
      });

    expect(filter({ kind: "payment" }).map((item) => item.id)).toEqual(["payment:pay-1"]);
    expect(filter({ kind: "adjustment" }).map((item) => item.id)).toEqual(["transaction:tx-rub"]);
    expect(filter({ periodKind: "date", date: "2026-12-10" }).map((item) => item.id)).toEqual([
      "transaction:tx-usd",
    ]);
    expect(filter({ periodKind: "month", month: "2026-11" }).map((item) => item.id)).toEqual([
      "payment:pay-1",
    ]);
    expect(filter({ periodKind: "year", year: "2026" })).toHaveLength(3);
    expect(filter({ supplier: "sup-1" }).map((item) => item.id)).toEqual(["payment:pay-1"]);
    expect(filter({ supplier: "none" }).map((item) => item.id)).toEqual([
      "transaction:tx-rub",
      "transaction:tx-usd",
    ]);
  });

  it("живой поиск работает по дате, сумме, валюте, курсу, поставщику и заказу", () => {
    const search = (value: string) =>
      filterPaymentHistoryOperations(operations, {
        ...EMPTY_PAYMENT_HISTORY_FILTERS,
        search: value,
      }).map((item) => item.id);

    expect(search("amazon")).toEqual(["payment:pay-1"]);
    expect(search("ЗК-000123")).toEqual(["payment:pay-1"]);
    expect(search("оплата")).toEqual(["payment:pay-1"]);
    expect(search("92,5")).toEqual(["transaction:tx-usd"]);
    expect(search("25000")).toEqual(["transaction:tx-rub"]);
    expect(search("11.12.2026")).toEqual(["transaction:tx-rub"]);
    expect(search("rub")).toEqual(["transaction:tx-rub"]);
    expect(search("нет-такого")).toEqual([]);
  });

  it("оплата через PayPal получает бейдж и фильтруется по нему", () => {
    const paypalPayment = {
      ...account.payments![0],
      id: "pay-pp",
      transactionId: "tx-pp",
      paymentAccountId: "pp-1",
      paymentAccount: { id: "pp-1", name: "PayPal main", kind: "paypal" },
    };
    const paypalOperations = buildPaymentAccountOperations({
      ...account,
      payments: [...(account.payments ?? []), paypalPayment],
    } as PaymentAccountView);
    const paypalOp = paypalOperations.find((operation) => operation.id === "payment:pay-pp");
    expect(paypalOp).toMatchObject({ isPaypal: true, kind: "payment" });
    expect(
      paypalOperations.find((operation) => operation.id === "payment:pay-1")?.isPaypal,
    ).toBe(false);

    const byBadge = filterPaymentHistoryOperations(paypalOperations, {
      ...EMPTY_PAYMENT_HISTORY_FILTERS,
      badge: "paypal",
    });
    expect(byBadge.map((operation) => operation.id)).toEqual(["payment:pay-pp"]);

    const bySearch = filterPaymentHistoryOperations(paypalOperations, {
      ...EMPTY_PAYMENT_HISTORY_FILTERS,
      search: "paypal",
    });
    expect(bySearch.map((operation) => operation.id)).toEqual(["payment:pay-pp"]);
  });
});
