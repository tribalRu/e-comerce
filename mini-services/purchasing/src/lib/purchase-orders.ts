// Заказы поставщику: создание с идемпотентностью, статусы, платежи и приёмка.
//
// Суммы позиций — USD; totalRUB/unitRUB фиксируются по курсу на момент
// создания заказа (курс может быть передан явно или взяться из платежа).
// Приёмка увеличивает остаток на выбранном складе и пишет StockTransaction.

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { nextPurchaseOrderNumber } from "@/lib/purchase-number";
import { applyStockDelta } from "@/lib/stock";
import type {
  CreatePurchaseOrderInput,
  PurchaseOrderStatus,
  RecordPaymentInput,
} from "@/lib/validation";

export const PURCHASE_ORDER_INCLUDE = {
  supplier: { select: { id: true, name: true, country: true, status: true } },
  supplierAddress: true,
  warehouse: { select: { id: true, name: true, kind: true } },
  items: true,
  payments: { orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }] },
  shipments: {
    orderBy: { createdAt: "asc" },
    include: {
      supplier: { select: { id: true, name: true } },
      forwarder: { select: { id: true, name: true } },
      fromWarehouse: { select: { id: true, name: true } },
      toWarehouse: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.PurchaseOrderInclude;

export type PurchaseOrderView = Prisma.PurchaseOrderGetPayload<{
  include: typeof PURCHASE_ORDER_INCLUDE;
}>;

const MAX_AMOUNT = 2_000_000_000;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export async function listPurchaseOrders(input?: {
  status?: PurchaseOrderStatus;
  supplierId?: string;
  userId?: string;
  orderNumber?: string;
  limit?: number;
}): Promise<PurchaseOrderView[]> {
  const where: Prisma.PurchaseOrderWhereInput = {};
  if (input?.status) where.status = input.status;
  if (input?.supplierId) where.supplierId = input.supplierId;
  if (input?.userId) where.userId = input.userId;
  if (input?.orderNumber) where.orderNumber = input.orderNumber;
  const take = input?.limit && input.limit > 0 ? Math.min(input.limit, 500) : 200;
  return db.purchaseOrder.findMany({
    where,
    include: PURCHASE_ORDER_INCLUDE,
    orderBy: { createdAt: "desc" },
    take,
  });
}

export async function getPurchaseOrder(id: string): Promise<PurchaseOrderView> {
  const order = await db.purchaseOrder.findUnique({
    where: { id },
    include: PURCHASE_ORDER_INCLUDE,
  });
  if (!order) throw notFound("ORDER_NOT_FOUND", "Заказ поставщику не найден");
  return order;
}

export async function createPurchaseOrder(
  input: CreatePurchaseOrderInput,
): Promise<{ order: PurchaseOrderView; repeated: boolean }> {
  if (input.idempotencyKey) {
    const existing = await db.purchaseOrder.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: PURCHASE_ORDER_INCLUDE,
    });
    if (existing) return { order: existing, repeated: true };
  }

  const supplier = await db.supplier.findUnique({
    where: { id: input.supplierId },
    select: { id: true, country: true, defaultForwarderId: true },
  });
  if (!supplier) throw notFound("SUPPLIER_NOT_FOUND", "Поставщик не найден");

  if (input.supplierAddressId) {
    const address = await db.supplierAddress.findFirst({
      where: { id: input.supplierAddressId, supplierId: input.supplierId },
      select: { id: true },
    });
    if (!address) throw badRequest("ADDRESS_NOT_FOUND", "Адрес поставщика не найден");
  }

  let forwarderAddress:
    | {
        id: string;
        country: string;
        label: string;
        address: string;
        recipient: string;
        phone: string;
        forwarder: { id: string; name: string };
      }
    | null = null;
  if (input.forwarderAddressId) {
    const found = await db.forwarderAddress.findUnique({
      where: { id: input.forwarderAddressId },
      select: {
        id: true,
        forwarderId: true,
        country: true,
        label: true,
        address: true,
        recipient: true,
        phone: true,
        forwarder: { select: { id: true, name: true } },
      },
    });
    if (
      !found ||
      !supplier.defaultForwarderId ||
      found.forwarderId !== supplier.defaultForwarderId
    ) {
      throw badRequest("ADDRESS_NOT_FOUND", "Адрес форвардера не найден");
    }
    if (
      supplier.country.trim() &&
      found.country.trim() &&
      supplier.country.trim().toUpperCase() !== found.country.trim().toUpperCase()
    ) {
      throw badRequest("ADDRESS_NOT_FOUND", "Адрес форвардера не из страны поставщика");
    }
    forwarderAddress = found;
  }

  if (input.warehouseId) {
    const warehouse = await db.warehouse.findUnique({
      where: { id: input.warehouseId },
      select: { id: true },
    });
    if (!warehouse) throw notFound("WAREHOUSE_NOT_FOUND", "Склад не найден");
  }

  const rate = input.exchangeRate ?? null;
  const subtotalUSD = input.items.reduce((sum, item) => sum + item.unitUSD * item.quantity, 0);
  const totalUSD = subtotalUSD + input.shippingUSD;
  if (!Number.isSafeInteger(subtotalUSD) || totalUSD > MAX_AMOUNT) {
    throw badRequest("TOTAL_TOO_BIG", "Сумма заказа слишком велика");
  }
  const status = input.status ?? "draft";
  const now = new Date();
  const orderedAt =
    input.orderedAt ?? (status !== "draft" && status !== "cancelled" ? now : null);
  const paidAt =
    input.paidAt ??
    (status === "paid" ||
    status === "shipped_to_forwarder" ||
    status === "at_forwarder" ||
    status === "shipped_to_store" ||
    status === "received"
      ? now
      : null);
  const receivedAt = status === "received" ? now : null;

  const items = input.items.map((item) => {
    const itemTotalUSD = item.unitUSD * item.quantity;
    const itemTotalRUB = rate === null ? 0 : Math.round(itemTotalUSD * rate);
    if (itemTotalUSD > MAX_AMOUNT || itemTotalRUB > MAX_AMOUNT) {
      throw badRequest("TOTAL_TOO_BIG", "Сумма позиции слишком велика");
    }
    return {
      productId: item.productId,
      name: item.name,
      sourceCodes: item.sourceCodes,
      quantity: item.quantity,
      unitUSD: item.unitUSD,
      unitRUB: rate === null ? 0 : Math.round(item.unitUSD * rate),
      totalUSD: itemTotalUSD,
      totalRUB: itemTotalRUB,
      comment: item.comment,
      receivedQuantity: 0,
    };
  });

  try {
    const order = await db.$transaction(async (tx) => {
      let supplierAddressId = input.supplierAddressId ?? null;
      if (forwarderAddress) {
        const existing = await tx.supplierAddress.findFirst({
          where: {
            supplierId: input.supplierId,
            country: forwarderAddress.country,
            address: forwarderAddress.address,
            recipient: forwarderAddress.recipient,
            phone: forwarderAddress.phone,
          },
          select: { id: true },
        });
        if (existing) {
          supplierAddressId = existing.id;
        } else {
          const created = await tx.supplierAddress.create({
            data: {
              supplierId: input.supplierId,
              country: forwarderAddress.country,
              label:
                forwarderAddress.label.trim() ||
                `Форвардер: ${forwarderAddress.forwarder.name}`,
              address: forwarderAddress.address,
              recipient: forwarderAddress.recipient,
              phone: forwarderAddress.phone,
              isDefault: false,
            },
            select: { id: true },
          });
          supplierAddressId = created.id;
        }
      }
      const number = await nextPurchaseOrderNumber(tx);
      return tx.purchaseOrder.create({
        data: {
          number,
          supplierId: input.supplierId,
          supplierAddressId,
          warehouseId: input.warehouseId ?? null,
          userId: input.userId ?? null,
          orderNumber: input.orderNumber ?? null,
          orderItemId: input.orderItemId ?? null,
          status,
          currency: input.currency,
          subtotalUSD,
          shippingUSD: input.shippingUSD,
          totalUSD,
          paidUSD: 0,
          exchangeRate: rate,
          exchangeRateSource: input.exchangeRateSource ?? null,
          orderedAt,
          paidAt,
          expectedAt: input.expectedAt ?? null,
          receivedAt,
          comment: input.comment,
          idempotencyKey: input.idempotencyKey ?? null,
          items: { create: items },
        },
        include: PURCHASE_ORDER_INCLUDE,
      });
    });
    return { order, repeated: false };
  } catch (error) {
    if (input.idempotencyKey) {
      const repeated = await db.purchaseOrder.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: PURCHASE_ORDER_INCLUDE,
      });
      if (repeated) return { order: repeated, repeated: true };
    }
    if (isUniqueViolation(error)) {
      throw conflict("ORDER_EXISTS", "Заказ с таким ключом идемпотентности уже существует");
    }
    throw error;
  }
}

export async function updatePurchaseOrderStatus(
  id: string,
  input: {
    status: PurchaseOrderStatus;
    orderedAt?: Date;
    paidAt?: Date;
    expectedAt?: Date;
    receivedAt?: Date;
    exchangeRate?: number;
    exchangeRateSource?: string;
    comment?: string;
  },
): Promise<PurchaseOrderView> {
  const existing = await db.purchaseOrder.findUnique({ where: { id } });
  if (!existing) throw notFound("ORDER_NOT_FOUND", "Заказ поставщику не найден");

  const now = new Date();
  const data: Prisma.PurchaseOrderUncheckedUpdateInput = { status: input.status };

  if (input.orderedAt !== undefined) data.orderedAt = input.orderedAt;
  else if (input.status === "ordered" && existing.orderedAt === null) data.orderedAt = now;

  if (input.paidAt !== undefined) data.paidAt = input.paidAt;
  else if (input.status === "paid" && existing.paidAt === null) data.paidAt = now;

  if (input.expectedAt !== undefined) data.expectedAt = input.expectedAt;

  if (input.receivedAt !== undefined) data.receivedAt = input.receivedAt;
  else if (input.status === "received" && existing.receivedAt === null) data.receivedAt = now;

  if (input.exchangeRate !== undefined) data.exchangeRate = input.exchangeRate;
  if (input.exchangeRateSource !== undefined) data.exchangeRateSource = input.exchangeRateSource;
  if (input.comment !== undefined) data.comment = input.comment;

  return db.purchaseOrder.update({
    where: { id },
    data,
    include: PURCHASE_ORDER_INCLUDE,
  });
}

export async function recordOrderPayment(
  orderId: string,
  input: RecordPaymentInput,
): Promise<{
  payment: Prisma.PaymentGetPayload<Record<string, never>>;
  order: PurchaseOrderView;
}> {
  return db.$transaction(async (tx) => {
    const order = await tx.purchaseOrder.findUnique({ where: { id: orderId } });
    if (!order) throw notFound("ORDER_NOT_FOUND", "Заказ поставщику не найден");

    const rate = input.exchangeRate ?? order.exchangeRate ?? null;
    const rateSource = input.exchangeRateSource ?? order.exchangeRateSource ?? null;
    const amountRUB = rate === null ? 0 : Math.round(input.amountUSD * rate);
    if (amountRUB > MAX_AMOUNT) {
      throw badRequest("TOTAL_TOO_BIG", "Сумма платежа слишком велика");
    }
    const paidAt = input.paidAt ?? new Date();

    let paymentAccountId = input.paymentAccountId ?? null;
    if (paymentAccountId) {
      const account = await tx.paymentAccount.findUnique({
        where: { id: paymentAccountId },
        select: { id: true },
      });
      if (!account) {
        throw badRequest("PAYMENT_ACCOUNT_NOT_FOUND", "Платёжный инструмент не найден");
      }
    } else if (input.accountName) {
      const matched = await tx.paymentAccount.findUnique({
        where: { name: input.accountName },
        select: { id: true },
      });
      if (matched) paymentAccountId = matched.id;
    }

    const payment = await tx.payment.create({
      data: {
        purchaseOrderId: orderId,
        amountUSD: input.amountUSD,
        exchangeRate: rate,
        exchangeRateSource: rateSource,
        amountRUB,
        paymentMethod: input.paymentMethod,
        accountName: input.accountName ?? "",
        accountId: input.accountId ?? "",
        paymentAccountId,
        transactionId: input.transactionId ?? "",
        paidAt,
        comment: input.comment ?? "",
      },
    });

    const sum = await tx.payment.aggregate({
      where: { purchaseOrderId: orderId },
      _sum: { amountUSD: true },
    });
    const paidUSD = sum._sum.amountUSD ?? 0;

    const updated = await tx.purchaseOrder.update({
      where: { id: orderId },
      data: {
        paidUSD,
        ...(order.exchangeRate === null && rate !== null
          ? { exchangeRate: rate, exchangeRateSource: rateSource }
          : input.exchangeRate !== undefined
            ? { exchangeRate: rate, exchangeRateSource: rateSource }
            : {}),
        ...(order.paidAt === null ? { paidAt } : {}),
      },
      include: PURCHASE_ORDER_INCLUDE,
    });

    return { payment, order: updated };
  });
}

export async function receivePurchaseOrder(
  orderId: string,
  input: {
    warehouseId?: string;
    receivedAt?: Date;
    note?: string;
    items?: Array<{ itemId: string; receivedQuantity: number }>;
  },
): Promise<PurchaseOrderView> {
  return db.$transaction(async (tx) => {
    const order = await tx.purchaseOrder.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) throw notFound("ORDER_NOT_FOUND", "Заказ поставщику не найден");

    const warehouseId = input.warehouseId ?? order.warehouseId;
    if (!warehouseId) {
      throw badRequest("WAREHOUSE_REQUIRED", "Укажите склад, на который пришёл товар");
    }
    const warehouse = await tx.warehouse.findUnique({
      where: { id: warehouseId },
      select: { id: true },
    });
    if (!warehouse) throw notFound("WAREHOUSE_NOT_FOUND", "Склад не найден");

    const byId = new Map(order.items.map((item) => [item.id, item]));
    const targets =
      input.items ?? order.items.map((item) => ({ itemId: item.id, receivedQuantity: item.quantity }));

    for (const target of targets) {
      const item = byId.get(target.itemId);
      if (!item) throw badRequest("ITEM_NOT_FOUND", "Позиция не найдена в заказе");
      if (target.receivedQuantity < item.receivedQuantity) {
        throw badRequest("RECEIVED_ALREADY", "Нельзя уменьшить принятое количество");
      }
      if (target.receivedQuantity > item.quantity) {
        throw badRequest("RECEIVED_TOO_HIGH", "Принято больше, чем заказано");
      }
      const delta = target.receivedQuantity - item.receivedQuantity;
      if (delta > 0) {
        await applyStockDelta(tx, {
          productId: item.productId,
          warehouseId,
          delta,
          kind: "receive",
          purchaseOrderId: order.id,
          note: input.note || `Приёмка по заказу ${order.number}`,
        });
        await tx.purchaseOrderItem.update({
          where: { id: item.id },
          data: { receivedQuantity: target.receivedQuantity },
        });
      }
    }

    const allReceived = order.items.every((item) => {
      const target = targets.find((value) => value.itemId === item.id);
      const received = target ? target.receivedQuantity : item.receivedQuantity;
      return received >= item.quantity;
    });

    return tx.purchaseOrder.update({
      where: { id: orderId },
      data: allReceived
        ? { status: "received", receivedAt: input.receivedAt ?? new Date() }
        : {},
      include: PURCHASE_ORDER_INCLUDE,
    });
  });
}
