// Шиппер в заказе: расчёт надбавки и нормализация устаревшего выбора.

import { describe, expect, it } from "vitest";
import { priceOrderItems } from "@/app/api/orders/_pricing";

const line = (over: { quantity?: number; withShipper?: boolean; price?: number; shipperAvailable?: boolean } = {}) => ({
  quantity: over.quantity ?? 1,
  withShipper: over.withShipper ?? false,
  product: {
    price: over.price ?? 1000,
    shipperAvailable: over.shipperAvailable ?? true,
  },
});

describe("priceOrderItems", () => {
  it("с шиппером: shipperFee = надбавка, total включает её за каждую единицу", () => {
    const result = priceOrderItems([line({ quantity: 2, withShipper: true })], 500);

    expect(result.total).toBe(3000);
    expect(result.items).toEqual([{ withShipper: true, shipperFee: 500 }]);
  });

  it("шиппер снят у товара: выбор нормализуется, надбавки нет", () => {
    const result = priceOrderItems([line({ withShipper: true, shipperAvailable: false })], 500);

    expect(result.total).toBe(1000);
    expect(result.items).toEqual([{ withShipper: false, shipperFee: 0 }]);
  });

  it("без выбора — без надбавки; смешанные позиции суммируются", () => {
    const result = priceOrderItems(
      [line({}), line({ withShipper: true, price: 2000 })],
      500,
    );

    expect(result.total).toBe(1000 + 2500);
    expect(result.items).toEqual([
      { withShipper: false, shipperFee: 0 },
      { withShipper: true, shipperFee: 500 },
    ]);
  });
});
