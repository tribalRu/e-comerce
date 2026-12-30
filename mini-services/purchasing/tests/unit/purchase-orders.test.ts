import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  createPurchaseOrder,
  deletePurchaseOrder,
  getPurchaseOrder,
  listPurchaseOrders,
  receivePurchaseOrder,
  recordOrderPayment,
  updatePurchaseOrder,
  updatePurchaseOrderStatus,
} from "@/lib/purchase-orders";
import { getOrderShipments, trackOrderShipment } from "@/lib/shipments";
import { getStockSummary } from "@/lib/stock";

let supplierId = "";
let addressId = "";
let otherAddressId = "";
let warehouseId = "";

const orderInput = (overrides: Record<string, unknown> = {}) => ({
  supplierId,
  warehouseId,
  currency: "USD",
  shippingUSD: 10,
  exchangeRate: 90,
  exchangeRateSource: "manual" as const,
  comment: "Тестовая закупка",
  items: [
    {
      productId: 15,
      name: "Кукла коллекционная",
      sourceCodes: '{"amazon":"B00TEST"}',
      quantity: 2,
      unitUSD: 100,
      comment: "",
    },
  ],
  ...overrides,
});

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

  const supplier = await db.supplier.create({
    data: {
      name: "Amazon",
      country: "US",
      addresses: {
        create: [
          { country: "US", label: "Основной", address: "123 Main St", isDefault: true },
          { country: "US", label: "Доп", address: "456 Oak Ave" },
        ],
      },
    },
    include: { addresses: true },
  });
  supplierId = supplier.id;
  addressId = supplier.addresses.find((address) => address.isDefault)?.id ?? "";
  otherAddressId = supplier.addresses.find((address) => !address.isDefault)?.id ?? "";
  const warehouse = await db.warehouse.create({
    data: { name: "Склад Магазина", kind: "store", country: "RU" },
  });
  warehouseId = warehouse.id;
});

describe("создание заказа поставщику", () => {
  it("считает суммы, курс и сквозной номер", async () => {
    const first = await createPurchaseOrder(orderInput());
    const second = await createPurchaseOrder(orderInput({ comment: "второй" }));
    expect(first.repeated).toBe(false);
    expect(first.order.number).toBe("ЗК-000001");
    expect(second.order.number).toBe("ЗК-000002");

    const order = first.order;
    expect(order.status).toBe("draft");
    expect(order.subtotalUSD).toBe(200);
    expect(order.shippingUSD).toBe(10);
    expect(order.totalUSD).toBe(210);
    expect(order.paidUSD).toBe(0);
    expect(order.exchangeRate).toBe(90);
    expect(order.supplier.name).toBe("Amazon");
    expect(order.items).toHaveLength(1);
    expect(order.items[0]).toMatchObject({
      productId: 15,
      name: "Кукла коллекционная",
      sourceCodes: '{"amazon":"B00TEST"}',
      quantity: 2,
      unitUSD: 100,
      unitRUB: 9000,
      totalUSD: 200,
      totalRUB: 18000,
      receivedQuantity: 0,
    });
  });

  it("без курса рублёвые поля нулевые", async () => {
    const { order } = await createPurchaseOrder(
      orderInput({ exchangeRate: undefined, exchangeRateSource: undefined }),
    );
    expect(order.exchangeRate).toBeNull();
    expect(order.items[0].unitRUB).toBe(0);
    expect(order.items[0].totalRUB).toBe(0);
  });

  it("стартовый статус и дата оплаты из формы нового заказа", async () => {
    const explicit = new Date("2026-12-20T00:00:00Z");
    const { order } = await createPurchaseOrder(
      orderInput({
        status: "paid",
        paidAt: explicit,
        exchangeRate: 95,
        exchangeRateSource: "manual",
      }),
    );
    expect(order.status).toBe("paid");
    expect(order.paidAt?.toISOString()).toBe(explicit.toISOString());
    expect(order.orderedAt).not.toBeNull();
    expect(order.exchangeRate).toBe(95);
    expect(order.exchangeRateSource).toBe("manual");
  });

  it("идемпотентность: повтор с тем же ключом возвращает тот же заказ", async () => {
    const body = orderInput({ idempotencyKey: "idem-key-12345" });
    const first = await createPurchaseOrder(body);
    const second = await createPurchaseOrder(body);
    expect(second.repeated).toBe(true);
    expect(second.order.id).toBe(first.order.id);
    expect(await db.purchaseOrder.count()).toBe(1);
  });

  it("несуществующий поставщик, склад и чужой адрес отклоняются", async () => {
    await expect(
      createPurchaseOrder(orderInput({ supplierId: "missing-supplier" })),
    ).rejects.toMatchObject({ status: 404, code: "SUPPLIER_NOT_FOUND" });
    await expect(
      createPurchaseOrder(orderInput({ warehouseId: "missing-warehouse" })),
    ).rejects.toMatchObject({ status: 404, code: "WAREHOUSE_NOT_FOUND" });

    const other = await db.supplier.create({ data: { name: "Target", country: "US" } });
    const foreign = await db.supplierAddress.create({
      data: { supplierId: other.id, country: "US", address: "789 Foreign Rd" },
    });
    await expect(
      createPurchaseOrder(orderInput({ supplierAddressId: foreign.id })),
    ).rejects.toMatchObject({ status: 400, code: "ADDRESS_NOT_FOUND" });
  });

  it("адрес поставщика сохраняется в заказе", async () => {
    const { order } = await createPurchaseOrder(orderInput({ supplierAddressId: otherAddressId }));
    expect(order.supplierAddress?.address).toBe("456 Oak Ave");
  });

  it("выбранный адрес форвардера сохраняется снимком в заказе", async () => {
    const forwarder = await db.forwarder.create({
      data: {
        name: "Prostobox",
        country: "US",
        addresses: {
          create: [
            { country: "US", address: "23 Industrial Blvd", isDefault: true },
            { country: "US", address: "1074 Yorklyn Rd", isDefault: false },
          ],
        },
      },
      include: { addresses: true },
    });
    await db.supplier.update({
      where: { id: supplierId },
      data: { defaultForwarderId: forwarder.id },
    });
    const second = forwarder.addresses.find((address) => !address.isDefault);
    if (!second) throw new Error("second forwarder address expected");
    const { order } = await createPurchaseOrder(
      orderInput({ forwarderAddressId: second.id }),
    );
    expect(order.supplierAddressId).toBeTruthy();
    expect(order.supplierAddress).toMatchObject({
      country: "US",
      address: "1074 Yorklyn Rd",
      label: "Форвардер: Prostobox",
    });
  });

  it("сохраняет ссылки на покупателя и заказ сайта", async () => {
    const { order } = await createPurchaseOrder(
      orderInput({
        userId: "user-1",
        orderNumber: "КМ-000123",
        orderItemId: "order-item-9",
      }),
    );
    expect(order).toMatchObject({
      userId: "user-1",
      orderNumber: "КМ-000123",
      orderItemId: "order-item-9",
    });
  });

  it("редактирует позиции, суммы и курс, сохраняя принятое количество", async () => {
    const { order } = await createPurchaseOrder(orderInput());
    const itemId = order.items[0].id;
    await receivePurchaseOrder(order.id, {
      items: [{ itemId, receivedQuantity: 1 }],
    });

    const updated = await updatePurchaseOrder(order.id, {
      comment: "изменено",
      status: "paid",
      supplierOrderNumber: "AMZ-123456",
      shippingUSD: 25,
      exchangeRate: 100,
      exchangeRateSource: "freedom",
      items: [
        {
          id: itemId,
          productId: 15,
          name: "Кукла обновлённая",
          sourceCodes: "JKM52",
          quantity: 3,
          unitUSD: 120,
          comment: "новая позиция",
        },
        {
          productId: 16,
          name: "New doll",
          sourceCodes: "B001",
          quantity: 1,
          unitUSD: 50,
          comment: "",
        },
      ],
    });
    expect(updated.comment).toBe("изменено");
    expect(updated.status).toBe("paid");
    expect(updated.supplierOrderNumber).toBe("AMZ-123456");
    expect(updated.exchangeRate).toBe(100);
    expect(updated.subtotalUSD).toBe(410);
    expect(updated.shippingUSD).toBe(25);
    expect(updated.totalUSD).toBe(435);
    expect(updated.items).toHaveLength(2);
    expect(updated.items.find((item) => item.id === itemId)).toMatchObject({
      name: "Кукла обновлённая",
      quantity: 3,
      receivedQuantity: 1,
      unitUSD: 120,
      unitRUB: 12000,
      totalUSD: 360,
      totalRUB: 36000,
    });
  });

  it("удаляет свежий заказ и запрещает удаление после приёмки или платежа", async () => {
    const fresh = await createPurchaseOrder(orderInput());
    await deletePurchaseOrder(fresh.order.id);
    expect(await db.purchaseOrder.findUnique({ where: { id: fresh.order.id } })).toBeNull();

    const received = await createPurchaseOrder(orderInput({ comment: "принятый" }));
    await receivePurchaseOrder(received.order.id, {
      items: [{ itemId: received.order.items[0].id, receivedQuantity: 1 }],
    });
    await expect(deletePurchaseOrder(received.order.id)).rejects.toMatchObject({
      status: 409,
      code: "ORDER_HAS_RECEIVED_ITEMS",
    });

    const paid = await createPurchaseOrder(orderInput({ comment: "оплаченный" }));
    await recordOrderPayment(paid.order.id, {
      amountUSD: 100,
      paymentMethod: "card",
      accountName: "",
      accountId: "",
      transactionId: "",
      comment: "",
    });
    await expect(deletePurchaseOrder(paid.order.id)).rejects.toMatchObject({
      status: 409,
      code: "ORDER_HAS_PAYMENTS",
    });
  });
});

describe("статусы заказа", () => {
  it("ordered и paid проставляют даты автоматически, явные даты не затираются", async () => {
    const { order } = await createPurchaseOrder(orderInput());
    const ordered = await updatePurchaseOrderStatus(order.id, { status: "ordered" });
    expect(ordered.orderedAt).not.toBeNull();

    const explicit = new Date("2026-12-01T00:00:00Z");
    const paid = await updatePurchaseOrderStatus(order.id, {
      status: "paid",
      paidAt: explicit,
      comment: "оплачено",
    });
    expect(paid.paidAt?.toISOString()).toBe(explicit.toISOString());
    expect(paid.comment).toBe("оплачено");
    expect(paid.orderedAt?.toISOString()).toBe(ordered.orderedAt?.toISOString());

    const received = await updatePurchaseOrderStatus(order.id, { status: "received" });
    expect(received.receivedAt).not.toBeNull();
  });

  it("несуществующий заказ → 404", async () => {
    await expect(
      updatePurchaseOrderStatus("missing", { status: "ordered" }),
    ).rejects.toMatchObject({ status: 404, code: "ORDER_NOT_FOUND" });
  });
});

describe("платежи", () => {
  it("накапливает paidUSD, считает amountRUB и фиксирует курс на заказе", async () => {
    const { order } = await createPurchaseOrder(
      orderInput({ exchangeRate: undefined, exchangeRateSource: undefined }),
    );
    const first = await recordOrderPayment(order.id, {
      amountUSD: 100,
      paymentMethod: "card",
      accountName: "Карта Тинькофф …1234",
      accountId: "**** 1234",
      transactionId: "tx-1",
      exchangeRate: 92,
      exchangeRateSource: "unired",
      comment: "предоплата",
    });
    expect(first.payment).toMatchObject({
      amountUSD: 100,
      amountRUB: 9200,
      exchangeRate: 92,
      exchangeRateSource: "unired",
      paymentMethod: "card",
    });
    expect(first.order.paidUSD).toBe(100);
    expect(first.order.status).toBe("draft");
    expect(first.order.exchangeRate).toBe(92);
    expect(first.order.exchangeRateSource).toBe("unired");

    const second = await recordOrderPayment(order.id, {
      amountUSD: 110,
      paymentMethod: "paypal",
      accountName: "PayPal main",
      accountId: "pay@example.com",
      transactionId: "",
      comment: "",
    });
    expect(second.order.paidUSD).toBe(210);
    expect(second.order.status).toBe("paid");
    expect(second.payment.exchangeRate).toBe(92);
    expect(second.payment.amountRUB).toBe(110 * 92);
    expect(second.order.payments).toHaveLength(2);
    expect(second.order.paidAt).not.toBeNull();
  });
});

describe("приёмка на склад", () => {
  it("полная приёмка увеличивает остаток, пишет журнал и ставит статус received", async () => {
    const { order } = await createPurchaseOrder(orderInput());
    const received = await receivePurchaseOrder(order.id, { note: "Поставка пришла" });

    expect(received.status).toBe("received");
    expect(received.receivedAt).not.toBeNull();
    expect(received.items[0].receivedQuantity).toBe(2);

    const summary = await getStockSummary({ productId: 15 });
    expect(summary.tracked).toBe(true);
    expect(summary.available).toBe(2);

    const transactions = await db.stockTransaction.findMany({
      where: { purchaseOrderId: order.id },
    });
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({ delta: 2, kind: "receive", warehouseId });
  });

  it("частичная приёмка не меняет статус заказа и не даёт уменьшить принятое", async () => {
    const { order } = await createPurchaseOrder(orderInput());
    const itemId = order.items[0].id;

    const partial = await receivePurchaseOrder(order.id, {
      items: [{ itemId, receivedQuantity: 1 }],
    });
    expect(partial.status).toBe("draft");
    expect(partial.receivedAt).toBeNull();
    expect(partial.items[0].receivedQuantity).toBe(1);
    expect((await getStockSummary({ productId: 15 })).available).toBe(1);

    await expect(
      receivePurchaseOrder(order.id, { items: [{ itemId, receivedQuantity: 0 }] }),
    ).rejects.toMatchObject({ status: 400, code: "RECEIVED_ALREADY" });
    await expect(
      receivePurchaseOrder(order.id, { items: [{ itemId, receivedQuantity: 3 }] }),
    ).rejects.toMatchObject({ status: 400, code: "RECEIVED_TOO_HIGH" });
  });

  it("без склада и на несуществующем складе — ошибка", async () => {
    const { order } = await createPurchaseOrder(orderInput({ warehouseId: undefined }));
    await expect(receivePurchaseOrder(order.id, {})).rejects.toMatchObject({
      status: 400,
      code: "WAREHOUSE_REQUIRED",
    });
    await expect(
      receivePurchaseOrder(order.id, { warehouseId: "missing-warehouse" }),
    ).rejects.toMatchObject({ status: 404, code: "WAREHOUSE_NOT_FOUND" });
  });
});

describe("отслеживание отправок", () => {
  it("создаёт отправку supplier и обновляет её при повторе того же типа", async () => {
    const { order } = await createPurchaseOrder(orderInput());

    const created = await trackOrderShipment(order.id, {
      type: "supplier",
      trackNumber: "TRK-1",
      carrier: "UPS",
      status: "in_transit",
      sentAt: new Date("2026-12-01T00:00:00Z"),
      expectedAt: new Date("2026-12-05T00:00:00Z"),
    });
    expect(created.purchaseOrderId).toBe(order.id);
    expect(created.type).toBe("supplier");
    expect(created.trackNumber).toBe("TRK-1");
    expect(created.sentAt?.toISOString()).toBe("2026-12-01T00:00:00.000Z");

    const updated = await trackOrderShipment(order.id, {
      type: "supplier",
      status: "delivered",
      receivedAt: new Date("2026-12-04T00:00:00Z"),
      notes: "Получено на складе форвардера",
    });
    expect(updated.id).toBe(created.id);
    expect(updated.status).toBe("delivered");
    expect(updated.deliveryDays).toBe(3);
    expect(updated.notes).toBe("Получено на складе форвардера");
    expect(await db.shipment.count()).toBe(1);

    const forwarderLeg = await trackOrderShipment(order.id, {
      type: "forwarder",
      status: "pending",
      trackNumber: "Y003",
    });
    expect(forwarderLeg.id).not.toBe(created.id);
    expect(forwarderLeg.toWarehouseId).toBe(warehouseId);

    const shipments = await getOrderShipments(order.id);
    expect(shipments).toHaveLength(2);
  });

  it("обновление по shipmentId и несуществующий shipmentId", async () => {
    const { order } = await createPurchaseOrder(orderInput());
    const shipment = await trackOrderShipment(order.id, {
      type: "supplier",
      status: "in_transit",
    });
    const updated = await trackOrderShipment(order.id, {
      shipmentId: shipment.id,
      status: "customs",
      notes: "Таможня",
    });
    expect(updated.status).toBe("customs");

    await expect(
      trackOrderShipment(order.id, { shipmentId: "missing-shipment", status: "delivered" }),
    ).rejects.toMatchObject({ status: 404, code: "SHIPMENT_NOT_FOUND" });
  });

  it("выдача трек-номера переводит заказ в «Отправлен» и ставит дату отправки", async () => {
    const { order } = await createPurchaseOrder(orderInput({ status: "paid" }));
    const shipment = await trackOrderShipment(order.id, {
      type: "supplier",
      trackNumber: "1Z999AA10123456784",
      carrier: "UPS",
    });
    expect(shipment.sentAt).not.toBeNull();
    expect(shipment.status).toBe("in_transit");
    expect((await getPurchaseOrder(order.id)).status).toBe("shipped_to_forwarder");
  });

  it("приёмка закрывает отправку: доставлено с датой получения", async () => {
    const { order } = await createPurchaseOrder(orderInput({ status: "paid" }));
    await trackOrderShipment(order.id, { type: "supplier", trackNumber: "TRK-2" });
    const receivedAt = new Date("2026-12-10T00:00:00Z");
    const received = await receivePurchaseOrder(order.id, { receivedAt });
    expect(received.status).toBe("received");
    const [shipment] = await getOrderShipments(order.id);
    expect(shipment.status).toBe("delivered");
    expect(shipment.receivedAt?.toISOString()).toBe("2026-12-10T00:00:00.000Z");
  });

  it("смена статуса на «получено» закрывает отправку", async () => {
    const { order } = await createPurchaseOrder(orderInput({ status: "paid" }));
    await trackOrderShipment(order.id, { type: "supplier", trackNumber: "TRK-3" });
    await updatePurchaseOrderStatus(order.id, { status: "received" });
    const [shipment] = await getOrderShipments(order.id);
    expect(shipment.status).toBe("delivered");
    expect(shipment.receivedAt).not.toBeNull();
  });
});

describe("список заказов", () => {
  it("фильтры по статусу, поставщику и покупателю", async () => {
    const first = await createPurchaseOrder(orderInput({ userId: "u-1" }));
    await updatePurchaseOrderStatus(first.order.id, { status: "ordered" });
    await createPurchaseOrder(orderInput({ userId: "u-2" }));

    expect(await listPurchaseOrders()).toHaveLength(2);
    expect(await listPurchaseOrders({ status: "ordered" })).toHaveLength(1);
    expect(await listPurchaseOrders({ userId: "u-2" })).toHaveLength(1);
    expect(await listPurchaseOrders({ supplierId }) ).toHaveLength(2);
    expect(await listPurchaseOrders({ supplierId: "other" })).toHaveLength(0);
    expect((await getPurchaseOrder(first.order.id)).number).toBe("ЗК-000001");
    await expect(getPurchaseOrder("missing")).rejects.toMatchObject({ status: 404 });
  });
});
