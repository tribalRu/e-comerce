import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  configureStock,
  getStockSummary,
  listStock,
  listStockTransactions,
  transferStock,
} from "@/lib/stock";

async function makeWarehouse(name: string) {
  return db.warehouse.create({
    data: { name, kind: "store", country: "RU" },
  });
}

beforeEach(async () => {
  await db.stockTransaction.deleteMany();
  await db.stock.deleteMany();
  await db.warehouse.deleteMany();
});

describe("остатки на складах", () => {
  it("до настройки товар не учитывается, после установки нуля — учитывается", async () => {
    const warehouse = await makeWarehouse("Склад Магазина");
    expect((await getStockSummary({ productId: 77 })).tracked).toBe(false);

    await configureStock({ productId: 77, warehouseId: warehouse.id, quantity: 0 });
    const summary = await getStockSummary({ productId: 77 });
    expect(summary.tracked).toBe(true);
    expect(summary.available).toBe(0);
    expect(summary.stocks).toHaveLength(1);
  });

  it("настройка остатка пишет журнал adjust и обновляет количество", async () => {
    const warehouse = await makeWarehouse("Склад Магазина");
    await configureStock({ productId: 11, warehouseId: warehouse.id, quantity: 5 });
    await configureStock({
      productId: 11,
      warehouseId: warehouse.id,
      quantity: 3,
      note: "Инвентаризация",
    });

    const summary = await getStockSummary({ productId: 11 });
    expect(summary.available).toBe(3);
    const transactions = await listStockTransactions({ productId: 11 });
    expect(transactions.map((row) => row.delta)).toEqual([-2, 5]);
    expect(transactions[0].note).toBe("Инвентаризация");
  });

  it("резерв не может превышать остаток", async () => {
    const warehouse = await makeWarehouse("Склад Магазина");
    await expect(
      configureStock({ productId: 11, warehouseId: warehouse.id, quantity: 2, reserved: 3 }),
    ).rejects.toMatchObject({ status: 400, code: "RESERVED_TOO_HIGH" });
  });

  it("перемещение списывает с одного склада и приходит на другой", async () => {
    const store = await makeWarehouse("Склад Магазина");
    const forwarder = await makeWarehouse("Склад Форвардера");
    await configureStock({ productId: 5, warehouseId: forwarder.id, quantity: 4, reserved: 1 });

    const result = await transferStock({
      productId: 5,
      fromWarehouseId: forwarder.id,
      toWarehouseId: store.id,
      quantity: 3,
    });
    expect(result.from.quantity).toBe(1);
    expect(result.to.quantity).toBe(3);

    const summary = await getStockSummary({ productId: 5 });
    // На складе форвардера осталось quantity 1 при reserved 1 (доступно 0),
    // на складе магазина 3 без резерва — суммарно доступно 3.
    expect(summary.available).toBe(1 + 2);
    expect(summary.stocks).toHaveLength(2);
  });

  it("перемещение больше доступного (минус резерв) отклоняется", async () => {
    const store = await makeWarehouse("Склад Магазина");
    const forwarder = await makeWarehouse("Склад Форвардера");
    await configureStock({ productId: 5, warehouseId: forwarder.id, quantity: 4, reserved: 2 });

    await expect(
      transferStock({
        productId: 5,
        fromWarehouseId: forwarder.id,
        toWarehouseId: store.id,
        quantity: 3,
      }),
    ).rejects.toMatchObject({ status: 409, code: "INSUFFICIENT_STOCK" });
  });

  it("список остатков фильтруется по складу", async () => {
    const store = await makeWarehouse("Склад Магазина");
    const forwarder = await makeWarehouse("Склад Форвардера");
    await configureStock({ productId: 1, warehouseId: store.id, quantity: 2 });
    await configureStock({ productId: 1, warehouseId: forwarder.id, quantity: 5 });

    expect(await listStock({ warehouseId: store.id })).toHaveLength(1);
    expect(await listStock({ warehouseId: store.id })).toMatchObject([
      { productId: 1, quantity: 2, warehouseId: store.id },
    ]);
    const summary = await getStockSummary({ productId: 1, warehouseId: forwarder.id });
    expect(summary.available).toBe(5);
  });
});
