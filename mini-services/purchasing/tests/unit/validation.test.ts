import { describe, expect, it } from "vitest";
import {
  configureStockSchema,
  createExchangeRateSchema,
  createPaymentAccountSchema,
  createPurchaseOrderSchema,
  createSupplierSchema,
  transferStockSchema,
} from "@/lib/validation";

describe("zod-схемы purchasing", () => {
  it("поставщик: дефолты статуса/комментария и адреса", () => {
    const parsed = createSupplierSchema.parse({
      name: " Amazon ",
      country: "US",
      addresses: [{ country: "US", address: "123 Main St" }],
    });
    expect(parsed.name).toBe("Amazon");
    expect(parsed.status).toBe("active");
    expect(parsed.comment).toBe("");
    expect(parsed.addresses?.[0]).toMatchObject({
      label: "",
      recipient: "",
      phone: "",
      isDefault: false,
    });
  });

  it("поставщик: пустое название отклоняется", () => {
    const parsed = createSupplierSchema.safeParse({ name: "   ", country: "US" });
    expect(parsed.success).toBe(false);
  });

  it("заказ: валюта приводится к верхнему регистру, нужна хотя бы одна позиция", () => {
    const parsed = createPurchaseOrderSchema.parse({
      supplierId: "cuid-supplier-1",
      currency: "usd",
      items: [{ productId: 15, name: "Кукла", quantity: 2, unitUSD: 100 }],
    });
    expect(parsed.currency).toBe("USD");
    expect(parsed.items[0]).toMatchObject({ sourceCodes: "", comment: "" });
    expect(createPurchaseOrderSchema.safeParse({ supplierId: "x", items: [] }).success).toBe(false);
  });

  it("заказ: количество и цена проверяются", () => {
    expect(
      createPurchaseOrderSchema.safeParse({
        supplierId: "x",
        items: [{ productId: 1, name: "A", quantity: 0, unitUSD: 10 }],
      }).success,
    ).toBe(false);
    expect(
      createPurchaseOrderSchema.safeParse({
        supplierId: "x",
        items: [{ productId: 1, name: "A", quantity: 1, unitUSD: -1 }],
      }).success,
    ).toBe(false);
  });

  it("курс freedom требует сумму пополнения, другие источники — нет", () => {
    expect(
      createExchangeRateSchema.safeParse({
        source: "freedom",
        rate: 90,
        date: "2026-12-01",
      }).success,
    ).toBe(false);
    expect(
      createExchangeRateSchema.safeParse({
        source: "freedom",
        rate: 90,
        date: "2026-12-01",
        amountRUB: 25000,
      }).success,
    ).toBe(true);
    expect(
      createExchangeRateSchema.safeParse({
        source: "manual",
        rate: 90,
        date: "2026-12-01",
      }).success,
    ).toBe(true);
  });

  it("остатки: отрицательное количество и перемещение на тот же склад отклоняются", () => {
    expect(
      configureStockSchema.safeParse({
        productId: 1,
        warehouseId: "w1",
        quantity: -1,
      }).success,
    ).toBe(false);
    expect(
      transferStockSchema.safeParse({
        productId: 1,
        fromWarehouseId: "w1",
        toWarehouseId: "w1",
        quantity: 1,
      }).success,
    ).toBe(false);
    expect(
      transferStockSchema.safeParse({
        productId: 1,
        fromWarehouseId: "w1",
        toWarehouseId: "w2",
        quantity: 1,
      }).success,
    ).toBe(true);
  });

  it("платёжная карта: Visa/MasterCard и список валют", () => {
    const parsed = createPaymentAccountSchema.parse({
      name: " Карта Premium ",
      kind: "card",
      cardNetwork: "Visa",
      currency: "usd",
      currencies: ["usd", "eur", "rub"],
    });
    expect(parsed).toMatchObject({
      name: "Карта Premium",
      kind: "card",
      cardNetwork: "visa",
      currency: "USD",
      currencies: ["USD", "EUR", "RUB"],
    });
    expect(
      createPaymentAccountSchema.parse({
        name: "Crypto wallet",
        kind: "crypto",
        currencies: ["usdt"],
      }).currencies,
    ).toEqual(["USDT"]);
    expect(
      createPaymentAccountSchema.safeParse({
        name: "Карта",
        kind: "card",
        cardNetwork: "amex",
      }).success,
    ).toBe(false);
    expect(
      createPaymentAccountSchema.safeParse({
        name: "Карта",
        kind: "card",
        currencies: [],
      }).success,
    ).toBe(false);
  });
});
