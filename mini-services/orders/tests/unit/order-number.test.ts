import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { formatOrderNumber, nextOrderNumber } from "@/lib/order-number";

beforeEach(async () => {
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
  await db.counter.deleteMany();
});

describe("сквозная нумерация заказов", () => {
  it("формат: префикс КМ- и шесть цифр", () => {
    expect(formatOrderNumber(1)).toBe("КМ-000001");
    expect(formatOrderNumber(123456)).toBe("КМ-123456");
    expect(formatOrderNumber(1234567)).toBe("КМ-1234567");
  });

  it("номера идут подряд от счётчика", async () => {
    await db.counter.create({ data: { name: "order", value: 100 } });
    const first = await db.$transaction((tx) => nextOrderNumber(tx));
    const second = await db.$transaction((tx) => nextOrderNumber(tx));
    expect(first).toBe("КМ-000101");
    expect(second).toBe("КМ-000102");
  });

  it("без счётчика продолжает после максимального существующего номера", async () => {
    await db.order.create({
      data: {
        number: "КМ-900500",
        cartId: "numbering-test",
        customerName: "Тест",
        phone: "1",
        total: 1,
      },
    });
    const next = await db.$transaction((tx) => nextOrderNumber(tx));
    expect(next).toBe("КМ-900501");
  });
});
