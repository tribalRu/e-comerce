// Лимит покупки: остаток ограничивает, кроме товаров «под заказ».

import { describe, expect, it } from "vitest";
import { maxPurchasable } from "@/lib/purchase-limit";

describe("maxPurchasable", () => {
  it("обычный товар ограничен остатком", () => {
    expect(maxPurchasable({ stock: 3, orderable: false })).toBe(3);
    expect(maxPurchasable({ stock: 0, orderable: false })).toBe(0);
  });

  it("товар под заказ не ограничен остатком", () => {
    expect(maxPurchasable({ stock: 0, orderable: true })).toBe(Number.MAX_SAFE_INTEGER);
    expect(maxPurchasable({ stock: 2, orderable: true })).toBe(Number.MAX_SAFE_INTEGER);
  });
});
