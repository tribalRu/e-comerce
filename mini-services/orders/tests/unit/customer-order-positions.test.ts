import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { listCustomerOrderPositions } from "@/lib/customer-order-positions";

let sequence = 0;

async function createOrder(overrides: Record<string, unknown> = {}) {
  sequence += 1;
  return db.order.create({
    data: {
      number: `КМ-8${String(sequence).padStart(5, "0")}`,
      cartId: "customer-orders-test",
      customerName: "Иван",
      phone: "+7 999 123-45-67",
      total: 100,
      ...overrides,
    },
  });
}

async function addItem(orderId: string, overrides: Record<string, unknown> = {}) {
  return db.orderItem.create({
    data: {
      orderId,
      productId: 1,
      name: "Кукла",
      nameOriginal: "",
      sourceCodes: "",
      price: 1000,
      image: "",
      quantity: 1,
      ...overrides,
    },
  });
}

beforeEach(async () => {
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
});

afterEach(async () => {
  await db.orderItem.deleteMany();
  await db.order.deleteMany();
});

describe("orders: позиции заказов покупателей для закупок", () => {
  it("агрегирует подтверждённые заказы, исключает неоплаченные новые и отменённые без предоплаты", async () => {
    const prepaymentOrder = await createOrder({ status: "prepayment", paidAmount: 1000 });
    await addItem(prepaymentOrder.id, {
      productId: 3,
      name: "Кукла Зебра",
      nameOriginal: "Zebra doll",
      quantity: 2,
      sourceCodes: JSON.stringify({ amazon: "B001", upc: "111" }),
    });
    await addItem(prepaymentOrder.id, {
      productId: 1,
      name: "Alpha",
      nameOriginal: "",
      quantity: 1,
    });

    // Новый неоплаченный заказ с ожидаемой предоплатой не учитывается
    const newUnpaid = await createOrder({
      status: "new",
      prepaymentExpected: 1000,
      paidAmount: 0,
    });
    await addItem(newUnpaid.id, {
      productId: 5,
      nameOriginal: "New unpaid",
      quantity: 7,
    });

    const cancelledUnpaid = await createOrder({
      status: "cancelled",
      prepaymentExpected: 0,
      paidAmount: 0,
    });
    await addItem(cancelledUnpaid.id, {
      productId: 4,
      nameOriginal: "Cancelled only",
      quantity: 10,
    });

    // Отменённый, но с ожидаемой предоплатой — учитывается
    const cancelledWithExpected = await createOrder({
      status: "cancelled",
      prepaymentExpected: 1000,
      paidAmount: 0,
    });
    await addItem(cancelledWithExpected.id, {
      productId: 3,
      name: "Кукла Зебра 2",
      nameOriginal: "Zebra doll",
      quantity: 3,
      sourceCodes: JSON.stringify({ target: "T-2", amazon: "B002" }),
    });

    // Отменённый, но с оплаченной суммой — учитывается
    const cancelledPaid = await createOrder({
      status: "cancelled",
      prepaymentExpected: 0,
      paidAmount: 500,
    });
    await addItem(cancelledPaid.id, {
      productId: 2,
      nameOriginal: "Beta",
      quantity: 4,
      sourceCodes: JSON.stringify({ walmart: "W1", sku: "SKU-9" }),
    });

    // Доставленный заказ не исключается
    const delivered = await createOrder({ status: "delivered", paidAmount: 1000 });
    await addItem(delivered.id, {
      productId: 2,
      name: "Бета",
      nameOriginal: "Beta",
      quantity: 1,
      sourceCodes: JSON.stringify({ walmart: "W2" }),
    });

    expect(await listCustomerOrderPositions()).toEqual([
      { productId: 1, name: "Alpha", codes: [], quantity: 1 },
      {
        productId: 2,
        name: "Beta",
        codes: [
          { key: "walmart", label: "Walmart", values: ["W1", "W2"] },
          { key: "sku", label: "SKU", values: ["SKU-9"] },
        ],
        quantity: 5,
      },
      {
        productId: 3,
        name: "Zebra doll",
        codes: [
          { key: "amazon", label: "Amazon", values: ["B001", "B002"] },
          { key: "target", label: "Target", values: ["T-2"] },
          { key: "upc", label: "UPC/EAN", values: ["111"] },
        ],
        quantity: 5,
      },
    ]);
  });
});
