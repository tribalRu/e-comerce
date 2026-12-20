import { describe, expect, it } from "vitest";
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  isOrderStatus,
  orderStatusLabel,
} from "@/lib/order-status";

describe("order-status", () => {
  it("все статусы с метками", () => {
    expect([...ORDER_STATUSES]).toEqual([
      "new",
      "prepayment",
      "paid",
      "ordered",
      "ready",
      "shipped",
      "delivered",
      "cancelled",
    ]);
    for (const status of ORDER_STATUSES) expect(ORDER_STATUS_LABELS[status]).toBeTruthy();
  });

  it("isOrderStatus отсекает мусор", () => {
    expect(isOrderStatus("paid")).toBe(true);
    expect(isOrderStatus("delivered")).toBe(true);
    expect(isOrderStatus("archived")).toBe(false);
    expect(isOrderStatus(42)).toBe(false);
    expect(isOrderStatus(null)).toBe(false);
  });

  it("неизвестный старый статус показывается как есть", () => {
    expect(orderStatusLabel("paid")).toBe("Оплачен");
    expect(orderStatusLabel("legacy_value")).toBe("legacy_value");
  });
});
