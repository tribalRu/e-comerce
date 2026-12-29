import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createForwarder, deleteForwarder, listForwarders, updateForwarder } from "@/lib/forwarders";
import {
  calculatePaymentAccountBalances,
  createPaymentAccount,
  createPaymentAccountTransaction,
  deletePaymentAccount,
  getPaymentAccountHistory,
  listPaymentAccounts,
  listPaymentAccountsWithTransactions,
  reorderPaymentAccounts,
  updatePaymentAccount,
} from "@/lib/payment-accounts";
import { createPurchaseOrder, recordOrderPayment } from "@/lib/purchase-orders";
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
  await db.paymentAccountTransaction.deleteMany();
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

  it("дубль названия в той же стране → 409, в другой стране допустим", async () => {
    const supplier = await createSupplier({
      name: "Amazon",
      country: "US",
      status: "active",
      comment: "",
    });
    const germany = await createSupplier({
      name: "Amazon",
      country: "DE",
      status: "active",
      comment: "",
    });
    expect(germany.name).toBe("Amazon");
    expect(germany.country).toBe("DE");

    await expect(
      createSupplier({ name: "Amazon", country: "US", status: "active", comment: "" }),
    ).rejects.toMatchObject({ status: 409, code: "SUPPLIER_EXISTS" });
    await expect(
      updateSupplier(germany.id, { country: "US" }),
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
    expect(list).toHaveLength(2);
  });

  it("форвардер по умолчанию подставляет адрес и синхронизируется", async () => {
    const forwarder = await createForwarder({
      name: "Yumecs",
      country: "US",
      status: "active",
      comment: "",
      addresses: [
        {
          country: "US",
          label: "",
          address: "1 Warehouse Way",
          recipient: "Иван",
          phone: "",
          isDefault: true,
        },
      ],
    });

    const supplier = await createSupplier({
      name: "Amazon",
      country: "US",
      status: "active",
      comment: "",
      defaultForwarderId: forwarder.id,
    });
    expect(supplier.defaultForwarder).toMatchObject({ id: forwarder.id, name: "Yumecs" });
    expect(supplier.defaultForwarderId).toBe(forwarder.id);
    expect(supplier.addresses).toHaveLength(1);
    expect(supplier.addresses[0]).toMatchObject({
      country: "US",
      label: "Форвардер: Yumecs",
      address: "1 Warehouse Way",
      recipient: "Иван",
      isDefault: true,
    });

    // Смена адреса форвардера обновляет адрес-снимок у поставщика
    await updateForwarder(forwarder.id, {
      addresses: [
        {
          country: "US",
          label: "Новый склад",
          address: "2 New Dock",
          recipient: "",
          phone: "",
          isDefault: true,
        },
      ],
    });
    const synced = await listSuppliers();
    expect(synced[0].addresses[0]).toMatchObject({
      country: "US",
      label: "Новый склад",
      address: "2 New Dock",
    });

    // Снятие форвардера очищает адрес приёма
    const cleared = await updateSupplier(supplier.id, { defaultForwarderId: null });
    expect(cleared.defaultForwarderId).toBeNull();
    expect(cleared.defaultForwarder).toBeNull();
    expect(cleared.addresses).toHaveLength(0);
  });

  it("несуществующий форвардер и форвардер без адреса отклоняются", async () => {
    await expect(
      createSupplier({
        name: "Amazon",
        country: "US",
        status: "active",
        comment: "",
        defaultForwarderId: "missing-forwarder",
      }),
    ).rejects.toMatchObject({ status: 404, code: "FORWARDER_NOT_FOUND" });

    const emptyForwarder = await createForwarder({
      name: "Empty Forwarder",
      country: "US",
      status: "active",
      comment: "",
    });
    await expect(
      createSupplier({
        name: "Target",
        country: "US",
        status: "active",
        comment: "",
        defaultForwarderId: emptyForwarder.id,
      }),
    ).rejects.toMatchObject({ status: 400, code: "FORWARDER_NO_ADDRESS" });
  });

  it("удаление форвардера очищает адреса его поставщиков", async () => {
    const forwarder = await createForwarder({
      name: "Yumecs",
      country: "US",
      status: "active",
      comment: "",
      addresses: [
        {
          country: "US",
          label: "",
          address: "1 Warehouse Way",
          recipient: "",
          phone: "",
          isDefault: true,
        },
      ],
    });
    const supplier = await createSupplier({
      name: "Amazon",
      country: "US",
      status: "active",
      comment: "",
      defaultForwarderId: forwarder.id,
    });

    await deleteForwarder(forwarder.id);
    const row = await db.supplier.findUnique({
      where: { id: supplier.id },
      include: { addresses: true },
    });
    expect(row?.defaultForwarderId).toBeNull();
    expect(row?.defaultForwarderAddressId).toBeNull();
    expect(row?.addresses).toHaveLength(0);
  });

  it("выбор конкретного адреса форвардера и смена выбора", async () => {
    const forwarder = await createForwarder({
      name: "Multi Forwarder",
      country: "US",
      status: "active",
      comment: "",
      addresses: [
        { country: "US", label: "Основной", address: "1 Main St", recipient: "A", phone: "", isDefault: true },
        { country: "US", label: "Дополнительный", address: "2 Side St", recipient: "B", phone: "", isDefault: false },
      ],
    });
    const primary = forwarder.addresses.find((address) => address.label === "Основной");
    const secondary = forwarder.addresses.find((address) => address.label === "Дополнительный");
    expect(primary && secondary).toBeTruthy();

    const supplier = await createSupplier({
      name: "Amazon Multi",
      country: "US",
      status: "active",
      comment: "",
      defaultForwarderId: forwarder.id,
      defaultForwarderAddressId: secondary!.id,
    });
    expect(supplier.defaultForwarderAddressId).toBe(secondary!.id);
    expect(supplier.addresses).toHaveLength(1);
    expect(supplier.addresses[0]).toMatchObject({
      label: "Дополнительный",
      address: "2 Side St",
      recipient: "B",
      isDefault: true,
    });

    // Смена выбора — только по defaultForwarderAddressId (форвардер остаётся прежним)
    const switched = await updateSupplier(supplier.id, {
      defaultForwarderAddressId: primary!.id,
    });
    expect(switched.defaultForwarderAddressId).toBe(primary!.id);
    expect(switched.addresses[0]).toMatchObject({ label: "Основной", address: "1 Main St" });

    // Переключение форвардера без адреса берёт его основной адрес
    const other = await createForwarder({
      name: "Other Forwarder",
      country: "US",
      status: "active",
      comment: "",
      addresses: [
        { country: "US", label: "Другой склад", address: "9 Other Rd", recipient: "C", phone: "", isDefault: true },
      ],
    });
    const moved = await updateSupplier(supplier.id, { defaultForwarderId: other.id });
    expect(moved.defaultForwarderAddressId).toBe(other.addresses[0].id);
    expect(moved.addresses[0]).toMatchObject({ address: "9 Other Rd", recipient: "C" });
  });

  it("чужой адрес форвардера отклоняется", async () => {
    const first = await createForwarder({
      name: "First Forwarder",
      country: "US",
      status: "active",
      comment: "",
      addresses: [{ country: "US", label: "", address: "1 First St", recipient: "", phone: "", isDefault: true }],
    });
    const second = await createForwarder({
      name: "Second Forwarder",
      country: "US",
      status: "active",
      comment: "",
      addresses: [{ country: "US", label: "", address: "2 Second St", recipient: "", phone: "", isDefault: true }],
    });

    await expect(
      createSupplier({
        name: "Amazon Foreign Address",
        country: "US",
        status: "active",
        comment: "",
        defaultForwarderId: first.id,
        defaultForwarderAddressId: second.addresses[0].id,
      }),
    ).rejects.toMatchObject({ status: 400, code: "FORWARDER_ADDRESS_NOT_FOUND" });
  });

  it("правка форвардера сохраняет ID и выбранный адрес, удаление выбранного — откат на основной", async () => {
    const forwarder = await createForwarder({
      name: "Stable Forwarder",
      country: "US",
      status: "active",
      comment: "",
      addresses: [
        { country: "US", label: "Основной", address: "1 Main St", recipient: "A", phone: "", isDefault: true },
        { country: "US", label: "Дополнительный", address: "2 Side St", recipient: "B", phone: "", isDefault: false },
      ],
    });
    const primary = forwarder.addresses.find((address) => address.label === "Основной");
    const secondary = forwarder.addresses.find((address) => address.label === "Дополнительный");
    const supplier = await createSupplier({
      name: "Amazon Stable",
      country: "US",
      status: "active",
      comment: "",
      defaultForwarderId: forwarder.id,
      defaultForwarderAddressId: secondary!.id,
    });

    // Правка адреса с сохранением ID не сбивает выбор поставщика
    await updateForwarder(forwarder.id, {
      addresses: [
        { id: primary!.id, country: "US", label: "Основной", address: "1 Main St", recipient: "A", phone: "", isDefault: true },
        {
          id: secondary!.id,
          country: "US",
          label: "Дополнительный 2",
          address: "2 Side St",
          recipient: "B",
          phone: "",
          isDefault: false,
        },
      ],
    });
    let supplierRow = (await listSuppliers()).find((item) => item.id === supplier.id);
    expect(supplierRow?.defaultForwarderAddressId).toBe(secondary!.id);
    expect(supplierRow?.addresses[0]).toMatchObject({
      label: "Дополнительный 2",
      address: "2 Side St",
      recipient: "B",
    });

    // Удалили выбранный адрес — поставщик откатывается на основной
    await updateForwarder(forwarder.id, {
      addresses: [
        { id: primary!.id, country: "US", label: "Основной", address: "1 Main St", recipient: "A", phone: "", isDefault: true },
      ],
    });
    supplierRow = (await listSuppliers()).find((item) => item.id === supplier.id);
    expect(supplierRow?.defaultForwarderAddressId).toBe(primary!.id);
    expect(supplierRow?.addresses[0]).toMatchObject({ label: "Основной", address: "1 Main St" });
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
  it("структурированный адрес собирает полную строку и получателя", async () => {
    const forwarder = await createForwarder({
      name: "Yumecs Structured",
      country: "US",
      status: "active",
      comment: "",
      addresses: [
        {
          firstName: "Maksim",
          lastName: "Beletskii",
          city: "New Castle",
          line1: "23 Industrial Blvd",
          line2: "PM16110",
          zip: "19720-9005",
          state: "Delaware (DE)",
          workDays: "Пн–Пт",
          workTimeFrom: "09:00",
          workTimeTo: "18:00",
          phone: "+1 (302) 766 88 55",
          isDefault: true,
        },
      ],
    });
    const address = forwarder.addresses[0];
    expect(address).toMatchObject({
      country: "US",
      firstName: "Maksim",
      lastName: "Beletskii",
      city: "New Castle",
      line1: "23 Industrial Blvd",
      line2: "PM16110",
      zip: "19720-9005",
      state: "Delaware (DE)",
      workDays: "Пн–Пт",
      workTimeFrom: "09:00",
      workTimeTo: "18:00",
      phone: "+1 (302) 766 88 55",
      recipient: "Maksim Beletskii",
      address: "23 Industrial Blvd, PM16110, New Castle, Delaware (DE), 19720-9005",
      isDefault: true,
    });

    const supplier = await createSupplier({
      name: "Amazon Structured",
      country: "US",
      status: "active",
      comment: "",
      defaultForwarderId: forwarder.id,
    });
    expect(supplier.addresses[0]).toMatchObject({
      address: "23 Industrial Blvd, PM16110, New Castle, Delaware (DE), 19720-9005",
      recipient: "Maksim Beletskii",
      phone: "+1 (302) 766 88 55",
    });
  });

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

  it("при создании форвардера автоматически создаётся склад форвардера", async () => {
    const forwarder = await createForwarder({
      name: "Auto Warehouse Fwd",
      country: "DE",
      status: "active",
      comment: "",
    });
    const warehouses = await listWarehouses();
    const autoWarehouse = warehouses.find(
      (item) => item.name === forwarder.name && item.country === "DE",
    );
    expect(autoWarehouse).toMatchObject({
      name: "Auto Warehouse Fwd",
      kind: "forwarder",
      country: "DE",
      status: "active",
    });

    await expect(
      createForwarder({
        name: "Auto Warehouse Fwd",
        country: "DE",
        status: "active",
        comment: "",
      }),
    ).rejects.toMatchObject({ status: 409, code: "FORWARDER_EXISTS" });

    // То же имя форвардера в другой стране допустимо и создаёт свой склад
    const sameNameOtherCountry = await createForwarder({
      name: "Auto Warehouse Fwd",
      country: "US",
      status: "active",
      comment: "",
    });
    expect(sameNameOtherCountry).toMatchObject({ name: "Auto Warehouse Fwd", country: "US" });
    const sameNameWarehouses = await db.warehouse.findMany({
      where: { name: "Auto Warehouse Fwd" },
    });
    expect(sameNameWarehouses).toHaveLength(2);
    expect(sameNameWarehouses.map((item) => `${item.country}:${item.kind}`).sort()).toEqual([
      "DE:forwarder",
      "US:forwarder",
    ]);
    await expect(
      createForwarder({
        name: "Auto Warehouse Fwd",
        country: "US",
        status: "active",
        comment: "",
      }),
    ).rejects.toMatchObject({ status: 409, code: "FORWARDER_EXISTS" });

    // Склад с тем же названием в другой стране — отдельная запись, не трогаем
    const existing = await createWarehouse({
      name: "Existing Sync Fwd",
      kind: "store",
      country: "RU",
      address: "Старый адрес",
      status: "active",
    });
    await createForwarder({
      name: "Existing Sync Fwd",
      country: "US",
      status: "active",
      comment: "",
    });
    const usWarehouse = await db.warehouse.findUnique({
      where: { name_country: { name: "Existing Sync Fwd", country: "US" } },
    });
    expect(usWarehouse).toMatchObject({
      kind: "forwarder",
      country: "US",
      address: "",
    });
    const ruWarehouse = await db.warehouse.findUnique({ where: { id: existing.id } });
    expect(ruWarehouse).toMatchObject({
      kind: "store",
      country: "RU",
      address: "Старый адрес",
    });

    // Склад с тем же названием И страной — переиспользуется
    const sameCountry = await createWarehouse({
      name: "Same Country Fwd",
      kind: "store",
      country: "US",
      address: "Сохранённый адрес",
      status: "active",
    });
    await createForwarder({
      name: "Same Country Fwd",
      country: "US",
      status: "active",
      comment: "",
    });
    const sameCountryWarehouses = await db.warehouse.findMany({
      where: { name: "Same Country Fwd", country: "US" },
    });
    expect(sameCountryWarehouses).toHaveLength(1);
    expect(sameCountryWarehouses[0]).toMatchObject({
      id: sameCountry.id,
      kind: "forwarder",
      address: "Сохранённый адрес",
    });

    await deleteForwarder(forwarder.id);
    await deleteForwarder(sameNameOtherCountry.id);
    for (const name of ["Auto Warehouse Fwd", "Existing Sync Fwd", "Same Country Fwd"]) {
      const fwds = await db.forwarder.findMany({ where: { name } });
      for (const fwd of fwds) await deleteForwarder(fwd.id);
      const rows = await db.warehouse.findMany({ where: { name } });
      for (const row of rows) await deleteWarehouse(row.id);
    }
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

    // Дубль только при совпадении названия И страны
    const sameNameOtherCountry = await createWarehouse({
      name: "Склад Магазина",
      kind: "forwarder",
      country: "DE",
      address: "",
      status: "active",
    });
    expect(sameNameOtherCountry).toMatchObject({
      name: "Склад Магазина",
      country: "DE",
    });
    await expect(
      createWarehouse({
        name: "Склад Магазина",
        kind: "forwarder",
        country: "DE",
        address: "",
        status: "active",
      }),
    ).rejects.toMatchObject({ status: 409, code: "WAREHOUSE_EXISTS" });
    await expect(
      updateWarehouse(sameNameOtherCountry.id, { country: "RU" }),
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
    expect(await listWarehouses()).toHaveLength(2);
    await deleteWarehouse(warehouse.id);
    await deleteWarehouse(sameNameOtherCountry.id);
    expect(await db.warehouse.count()).toBe(0);
  });
});

describe("платёжные инструменты", () => {
  it("CRUD, уникальность названия, Visa/MasterCard и несколько валют", async () => {
    const account = await createPaymentAccount({
      name: "Карта Тинькофф …1234",
      kind: "card",
      accountId: "**** 1234",
    });
    expect(account).toMatchObject({
      currency: "USD",
      currencies: "USD",
      cardNetwork: "",
      isEnabled: true,
    });
    await expect(
      createPaymentAccount({ name: "Карта Тинькофф …1234", kind: "card" }),
    ).rejects.toMatchObject({ status: 409, code: "PAYMENT_ACCOUNT_EXISTS" });

    const card = await createPaymentAccount({
      name: "Карта Premium …5678",
      kind: "card",
      cardNetwork: "visa",
      accountId: "**** 5678",
      currencies: ["USD", "EUR", "RUB"],
    });
    expect(card).toMatchObject({
      cardNetwork: "visa",
      currency: "USD",
      currencies: "USD,EUR,RUB",
    });

    const updated = await updatePaymentAccount(card.id, {
      cardNetwork: "mastercard",
      currencies: ["EUR", "RUB"],
    });
    expect(updated).toMatchObject({
      cardNetwork: "mastercard",
      currency: "EUR",
      currencies: "EUR,RUB",
    });

    const singleUpdated = await updatePaymentAccount(account.id, {
      isEnabled: false,
      currency: "RUB",
    });
    expect(singleUpdated).toMatchObject({
      isEnabled: false,
      currency: "RUB",
      currencies: "RUB",
    });

    // Для не-карты платёжная система очищается, остаются только допустимые валюты
    const paypal = await updatePaymentAccount(card.id, { kind: "paypal" });
    expect(paypal).toMatchObject({
      kind: "paypal",
      cardNetwork: "",
      currency: "RUB",
      currencies: "RUB",
    });

    expect(await listPaymentAccounts()).toHaveLength(2);
    await deletePaymentAccount(account.id);
    await deletePaymentAccount(card.id);
    expect(await db.paymentAccount.count()).toBe(0);
  });

  it("UnionPay, PayPal, Crypto: валюты по типу и проверка допустимых", async () => {
    const unionpay = await createPaymentAccount({
      name: "UnionPay Card",
      kind: "card",
      cardNetwork: "unionpay",
      currencies: ["CNY", "RUB"],
    });
    expect(unionpay).toMatchObject({
      cardNetwork: "unionpay",
      currency: "CNY",
      currencies: "CNY,RUB",
    });

    const crypto = await createPaymentAccount({
      name: "Crypto Wallet",
      kind: "crypto",
    });
    expect(crypto).toMatchObject({
      kind: "crypto",
      cardNetwork: "",
      currency: "USDT",
      currencies: "USDT",
    });

    const paypal = await createPaymentAccount({
      name: "PayPal Main",
      kind: "paypal",
      currencies: ["USD", "RUB"],
    });
    expect(paypal).toMatchObject({
      kind: "paypal",
      currency: "USD",
      currencies: "USD,RUB",
    });

    await expect(
      createPaymentAccount({
        name: "Bad Visa",
        kind: "card",
        cardNetwork: "visa",
        currencies: ["CNY"],
      }),
    ).rejects.toMatchObject({ status: 400, code: "PAYMENT_CURRENCY_NOT_ALLOWED" });
    await expect(
      updatePaymentAccount(unionpay.id, { currencies: ["USD"] }),
    ).rejects.toMatchObject({ status: 400, code: "PAYMENT_CURRENCY_NOT_ALLOWED" });

    const switched = await updatePaymentAccount(paypal.id, { kind: "crypto" });
    expect(switched).toMatchObject({
      kind: "crypto",
      cardNetwork: "",
      currency: "USDT",
      currencies: "USDT",
    });

    await deletePaymentAccount(unionpay.id);
    await deletePaymentAccount(crypto.id);
    await deletePaymentAccount(paypal.id);
  });

  it("пополнения, корректировки, надбавка +1% и баланс по валютам", async () => {
    const card = await createPaymentAccount({
      name: "Balance Card",
      kind: "card",
      cardNetwork: "visa",
      currencies: ["USD", "EUR", "RUB"],
    });

    const usd = await createPaymentAccountTransaction(card.id, {
      type: "topup",
      amount: 100,
      currency: "USD",
      rate: 92.5,
      occurredAt: new Date("2026-12-10T10:00:00Z"),
    });
    expect(usd).toMatchObject({
      type: "topup",
      amount: 100,
      currency: "USD",
      rate: 92.5,
      isSubsequent: false,
    });

    await expect(
      createPaymentAccountTransaction(card.id, {
        type: "topup",
        amount: 50,
        currency: "EUR",
      }),
    ).rejects.toMatchObject({ status: 400, code: "RATE_REQUIRED" });
    await expect(
      createPaymentAccountTransaction(card.id, {
        type: "topup",
        amount: 10,
        currency: "CNY",
        rate: 12,
      }),
    ).rejects.toMatchObject({ status: 400, code: "PAYMENT_CURRENCY_NOT_ALLOWED" });

    const adjustment = await createPaymentAccountTransaction(card.id, {
      type: "adjustment",
      amount: -30,
      currency: "USD",
      occurredAt: new Date("2026-12-11T10:00:00Z"),
    });
    expect(adjustment).toMatchObject({
      type: "adjustment",
      amount: -30,
      rate: null,
      isSubsequent: false,
    });
    await expect(
      createPaymentAccountTransaction(card.id, {
        type: "adjustment",
        amount: 0,
        currency: "USD",
      }),
    ).rejects.toMatchObject({ status: 400, code: "INVALID_AMOUNT" });

    // Первое пополнение месяца до 25 000 ₽ — без надбавки
    const firstRub = await createPaymentAccountTransaction(card.id, {
      type: "topup",
      amount: 25000,
      currency: "RUB",
      occurredAt: new Date("2026-12-05T10:00:00Z"),
    });
    expect(firstRub).toMatchObject({ rate: null, isSubsequent: false });

    // Любое последующее пополнение в том же месяце — +1%
    const secondRub = await createPaymentAccountTransaction(card.id, {
      type: "topup",
      amount: 100,
      currency: "RUB",
      occurredAt: new Date("2026-12-20T10:00:00Z"),
    });
    expect(secondRub.isSubsequent).toBe(true);

    // Первое пополнение месяца больше 25 000 ₽ — тоже +1%
    const firstOverLimit = await createPaymentAccountTransaction(card.id, {
      type: "topup",
      amount: 30000,
      currency: "RUB",
      occurredAt: new Date("2027-01-05T10:00:00Z"),
    });
    expect(firstOverLimit.isSubsequent).toBe(true);

    // В новом месяце счётчик сбрасывается
    const nextMonth = await createPaymentAccountTransaction(card.id, {
      type: "topup",
      amount: 20000,
      currency: "RUB",
      occurredAt: new Date("2027-02-05T10:00:00Z"),
    });
    expect(nextMonth.isSubsequent).toBe(false);

    const detailed = (await listPaymentAccountsWithTransactions()).find(
      (account) => account.id === card.id,
    );
    expect(detailed?.transactions).toHaveLength(6);
    expect(detailed?.balances).toEqual([
      { currency: "USD", amount: 70 },
      { currency: "EUR", amount: 0 },
      { currency: "RUB", amount: 75100 },
    ]);
    expect(
      calculatePaymentAccountBalances(
        { currency: "USD", currencies: "USD,EUR" },
        [{ currency: "USD", amount: 10.005 }],
      ),
    ).toEqual([
      { currency: "USD", amount: 10.01 },
      { currency: "EUR", amount: 0 },
    ]);
    expect(
      calculatePaymentAccountBalances(
        { currency: "USD", currencies: "USD,EUR" },
        [{ currency: "USD", amount: 100 }],
        [{ amount: 30, currency: "USD" }],
      ),
    ).toEqual([
      { currency: "USD", amount: 70 },
      { currency: "EUR", amount: 0 },
    ]);
    expect(
      calculatePaymentAccountBalances(
        { currency: "USDT", currencies: "USDT", kind: "crypto" },
        [{ currency: "USDT", amount: 50 }],
        [{ amount: 20, currency: "USD" }],
      ),
    ).toEqual([{ currency: "USDT", amount: 30 }]);

    await deletePaymentAccount(card.id);
    expect(await db.paymentAccountTransaction.count()).toBe(0);
  });

  it("история инструмента включает оплаты заказов с поставщиком", async () => {
    const supplier = await createSupplier({
      name: "History Supplier",
      country: "US",
      status: "active",
      comment: "",
      addresses: [],
    });
    const card = await createPaymentAccount({
      name: "History Card",
      kind: "card",
      cardNetwork: "visa",
      accountId: "**** 4321",
      currencies: ["USD", "RUB"],
    });
    await createPaymentAccountTransaction(card.id, {
      type: "topup",
      amount: 300,
      currency: "USD",
      rate: 92,
      occurredAt: new Date("2026-12-10T10:00:00Z"),
    });
    const { order } = await createPurchaseOrder({
      supplierId: supplier.id,
      items: [
        {
          productId: 1,
          name: "Товар",
          sourceCodes: "",
          quantity: 1,
          unitUSD: 150,
          comment: "",
        },
      ],
      shippingUSD: 0,
      currency: "USD",
      comment: "",
    });
    const explicit = await recordOrderPayment(order.id, {
      amountUSD: 100,
      paymentMethod: "card",
      accountName: card.name,
      accountId: card.accountId,
      paymentAccountId: card.id,
      exchangeRate: 91,
      exchangeRateSource: "manual",
      transactionId: "tx-history-1",
      comment: "Оплата заказа",
    });
    expect(explicit.payment.paymentAccountId).toBe(card.id);

    // Оплата без явного id, но с названием инструмента — тоже привязывается
    const byName = await recordOrderPayment(order.id, {
      amountUSD: 50,
      paymentMethod: "card",
      accountName: card.name,
      accountId: card.accountId,
      transactionId: "tx-history-2",
      comment: "",
    });
    expect(byName.payment.paymentAccountId).toBe(card.id);

    const history = await getPaymentAccountHistory(card.id);
    expect(history.transactions).toHaveLength(1);
    expect(history.payments).toHaveLength(2);
    expect(history.payments[0]).toMatchObject({
      paymentAccountId: card.id,
      transactionId: "tx-history-2",
      purchaseOrder: {
        number: order.number,
        supplier: { id: supplier.id, name: "History Supplier" },
      },
    });
    expect(history.balances).toEqual([
      { currency: "USD", amount: 150 },
      { currency: "RUB", amount: 0 },
    ]);

    await deletePaymentAccount(card.id);
    expect((await db.payment.findUnique({ where: { id: explicit.payment.id } }))?.paymentAccountId).toBeNull();
  });

  it("пользовательский порядок инструментов сохраняется при выборке", async () => {
    const first = await createPaymentAccount({
      name: "Order A",
      kind: "paypal",
      currencies: ["USD"],
    });
    const second = await createPaymentAccount({
      name: "Order B",
      kind: "paypal",
      currencies: ["USD"],
    });
    const third = await createPaymentAccount({
      name: "Order C",
      kind: "paypal",
      currencies: ["USD"],
    });
    expect((await listPaymentAccounts()).map((account) => account.id)).toEqual([
      first.id,
      second.id,
      third.id,
    ]);

    const reordered = await reorderPaymentAccounts([third.id, first.id, second.id]);
    expect(reordered.map((account) => account.id)).toEqual([third.id, first.id, second.id]);
    expect((await listPaymentAccounts()).map((account) => account.id)).toEqual([
      third.id,
      first.id,
      second.id,
    ]);
    expect((await listPaymentAccountsWithTransactions()).map((account) => account.id)).toEqual([
      third.id,
      first.id,
      second.id,
    ]);

    await expect(
      reorderPaymentAccounts([third.id, "missing-account"]),
    ).rejects.toMatchObject({ status: 400, code: "PAYMENT_ACCOUNT_NOT_FOUND" });

    await deletePaymentAccount(first.id);
    await deletePaymentAccount(second.id);
    await deletePaymentAccount(third.id);
  });

  it("PayPal связывается с картой, а её история получает оплаты PayPal", async () => {
    const supplier = await createSupplier({
      name: "Linked Supplier",
      country: "US",
      status: "active",
      comment: "",
      addresses: [],
    });
    const card = await createPaymentAccount({
      name: "Linked Card",
      kind: "card",
      cardNetwork: "visa",
      accountId: "**** 7777",
      currencies: ["USD", "RUB"],
    });
    const paypal = await createPaymentAccount({
      name: "Linked PayPal",
      kind: "paypal",
      currencies: ["USD", "RUB"],
    });
    const crypto = await createPaymentAccount({
      name: "Linked Crypto",
      kind: "crypto",
    });

    const linked = await updatePaymentAccount(paypal.id, { linkedAccountId: card.id });
    expect(linked.linkedAccountId).toBe(card.id);
    await expect(
      updatePaymentAccount(paypal.id, { linkedAccountId: crypto.id }),
    ).rejects.toMatchObject({ status: 400, code: "PAYMENT_ACCOUNT_LINK_CRYPTO" });
    await expect(
      updatePaymentAccount(paypal.id, { linkedAccountId: paypal.id }),
    ).rejects.toMatchObject({ status: 400, code: "PAYMENT_ACCOUNT_LINK_SELF" });

    await createPaymentAccountTransaction(card.id, {
      type: "topup",
      amount: 100,
      currency: "USD",
      rate: 92,
      occurredAt: new Date("2026-12-10T10:00:00Z"),
    });
    const { order } = await createPurchaseOrder({
      supplierId: supplier.id,
      items: [
        {
          productId: 1,
          name: "Товар",
          sourceCodes: "",
          quantity: 1,
          unitUSD: 50,
          comment: "",
        },
      ],
      shippingUSD: 0,
      currency: "USD",
      comment: "",
    });
    await recordOrderPayment(order.id, {
      amountUSD: 40,
      paymentMethod: "paypal",
      accountName: paypal.name,
      accountId: paypal.accountId,
      paymentAccountId: paypal.id,
      exchangeRate: 91,
      exchangeRateSource: "manual",
      transactionId: "tx-paypal-1",
      comment: "",
    });

    const cardHistory = await getPaymentAccountHistory(card.id);
    expect(cardHistory.payments).toHaveLength(1);
    expect(cardHistory.payments[0]).toMatchObject({
      amountUSD: 40,
      paymentAccount: { id: paypal.id, name: paypal.name, kind: "paypal" },
      purchaseOrder: { supplier: { id: supplier.id, name: "Linked Supplier" } },
    });
    expect(cardHistory.balances).toEqual([
      { currency: "USD", amount: 60 },
      { currency: "RUB", amount: 0 },
    ]);
    const listedCard = (await listPaymentAccountsWithTransactions()).find(
      (item) => item.id === card.id,
    );
    expect(listedCard?.balances?.[0]).toMatchObject({ currency: "USD", amount: 60 });

    // Если связанная карта перестаёт быть картой, ссылка сбрасывается
    await updatePaymentAccount(card.id, { kind: "crypto", currencies: ["USDT"] });
    expect((await db.paymentAccount.findUnique({ where: { id: paypal.id } }))?.linkedAccountId).toBeNull();

    await deletePaymentAccount(card.id);
    await deletePaymentAccount(paypal.id);
    await deletePaymentAccount(crypto.id);
  });
});
