import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createForwarder, deleteForwarder, listForwarders, updateForwarder } from "@/lib/forwarders";
import {
  createPaymentAccount,
  deletePaymentAccount,
  listPaymentAccounts,
  updatePaymentAccount,
} from "@/lib/payment-accounts";
import {
  createSupplier,
  deleteSupplier,
  listSuppliers,
  updateSupplier,
} from "@/lib/suppliers";
import { createWarehouse, deleteWarehouse, listWarehouses, updateWarehouse } from "@/lib/warehouses";

beforeEach(async () => {
  await db.stockTransaction.deleteMany();
  await db.stock.deleteMany();
  await db.payment.deleteMany();
  await db.shipment.deleteMany();
  await db.purchaseOrderItem.deleteMany();
  await db.purchaseOrder.deleteMany();
  await db.counter.deleteMany();
  await db.supplierAddress.deleteMany();
  await db.supplier.deleteMany();
  await db.forwarderAddress.deleteMany();
  await db.forwarder.deleteMany();
  await db.warehouse.deleteMany();
  await db.paymentAccount.deleteMany();
});

describe("поставщики", () => {
  it("создание с адресами: ровно один основной (первый по умолчанию)", async () => {
    const supplier = await createSupplier({
      name: "Amazon",
      country: "US",
      status: "active",
      comment: "",
      addresses: [
        { country: "US", label: "A", address: "1 First St", recipient: "", phone: "", isDefault: false },
        { country: "US", label: "B", address: "2 Second St", recipient: "", phone: "", isDefault: false },
      ],
    });
    expect(supplier.addresses).toHaveLength(2);
    expect(supplier.addresses.filter((address) => address.isDefault)).toHaveLength(1);
    expect(supplier.addresses[0].isDefault).toBe(true);
    expect(supplier._count.orders).toBe(0);
  });

  it("дубль названия → 409, редактирование заменяет адреса", async () => {
    const supplier = await createSupplier({
      name: "Amazon",
      country: "US",
      status: "active",
      comment: "",
    });
    await expect(
      createSupplier({ name: "Amazon", country: "US", status: "active", comment: "" }),
    ).rejects.toMatchObject({ status: 409, code: "SUPPLIER_EXISTS" });

    const updated = await updateSupplier(supplier.id, {
      name: "Amazon US",
      status: "suspended",
      addresses: [{ country: "US", label: "Новый", address: "9 New Rd", recipient: "", phone: "", isDefault: true }],
    });
    expect(updated.name).toBe("Amazon US");
    expect(updated.status).toBe("suspended");
    expect(updated.addresses).toHaveLength(1);
    expect(updated.addresses[0].address).toBe("9 New Rd");

    const list = await listSuppliers();
    expect(list).toHaveLength(1);
  });

  it("удаление: с заказами запрещено, без заказов — можно", async () => {
    const supplier = await createSupplier({
      name: "Amazon",
      country: "US",
      status: "active",
      comment: "",
    });
    const warehouse = await db.warehouse.create({
      data: { name: "Склад Магазина", kind: "store" },
    });
    const order = await db.purchaseOrder.create({
      data: {
        number: "ЗК-000001",
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        items: {
          create: [{ productId: 1, name: "Товар", quantity: 1, unitUSD: 10, totalUSD: 10 }],
        },
      },
    });

    await expect(deleteSupplier(supplier.id)).rejects.toMatchObject({
      status: 409,
      code: "SUPPLIER_HAS_ACTIVE_ORDERS",
    });
    await db.purchaseOrder.update({ where: { id: order.id }, data: { status: "cancelled" } });
    await expect(deleteSupplier(supplier.id)).rejects.toMatchObject({
      status: 409,
      code: "SUPPLIER_HAS_ORDERS",
    });

    const fresh = await createSupplier({
      name: "Target",
      country: "US",
      status: "active",
      comment: "",
    });
    await deleteSupplier(fresh.id);
    expect(await db.supplier.count()).toBe(1);
  });
});

describe("форвардеры", () => {
  it("создание, редактирование, удаление", async () => {
    const forwarder = await createForwarder({
      name: "Yumecs",
      country: "US",
      status: "active",
      comment: "",
      addresses: [{ country: "US", address: "1 Warehouse Way", label: "", recipient: "", phone: "", isDefault: false }],
    });
    expect(forwarder.addresses).toHaveLength(1);
    await expect(
      createForwarder({ name: "Yumecs", country: "US", status: "active", comment: "" }),
    ).rejects.toMatchObject({ status: 409, code: "FORWARDER_EXISTS" });

    const updated = await updateForwarder(forwarder.id, { country: "DE" });
    expect(updated.country).toBe("DE");
    expect(await listForwarders()).toHaveLength(1);
    await deleteForwarder(forwarder.id);
    expect(await db.forwarder.count()).toBe(0);
  });
});

describe("склады", () => {
  it("создание, дубль названия, удаление только без остатков", async () => {
    const warehouse = await createWarehouse({
      name: "Склад Магазина",
      kind: "store",
      country: "RU",
      address: "Москва",
      status: "active",
    });
    await expect(
      createWarehouse({
        name: "Склад Магазина",
        kind: "store",
        country: "RU",
        address: "",
        status: "active",
      }),
    ).rejects.toMatchObject({ status: 409, code: "WAREHOUSE_EXISTS" });

    await db.stock.create({
      data: { productId: 1, warehouseId: warehouse.id, quantity: 1 },
    });
    await expect(deleteWarehouse(warehouse.id)).rejects.toMatchObject({
      status: 409,
      code: "WAREHOUSE_HAS_STOCK",
    });
    await db.stock.deleteMany();
    const updated = await updateWarehouse(warehouse.id, { status: "inactive" });
    expect(updated.status).toBe("inactive");
    expect(await listWarehouses()).toHaveLength(1);
    await deleteWarehouse(warehouse.id);
    expect(await db.warehouse.count()).toBe(0);
  });
});

describe("платёжные инструменты", () => {
  it("CRUD и уникальность названия", async () => {
    const account = await createPaymentAccount({
      name: "Карта Тинькофф …1234",
      kind: "card",
      accountId: "**** 1234",
    });
    expect(account).toMatchObject({ currency: "USD", isEnabled: true });
    await expect(
      createPaymentAccount({ name: "Карта Тинькофф …1234", kind: "card" }),
    ).rejects.toMatchObject({ status: 409, code: "PAYMENT_ACCOUNT_EXISTS" });

    const updated = await updatePaymentAccount(account.id, { isEnabled: false, currency: "RUB" });
    expect(updated).toMatchObject({ isEnabled: false, currency: "RUB" });
    expect(await listPaymentAccounts()).toHaveLength(1);
    await deletePaymentAccount(account.id);
    expect(await db.paymentAccount.count()).toBe(0);
  });
});
