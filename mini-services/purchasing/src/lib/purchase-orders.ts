// Заказы поставщику: создание с идемпотентностью, статусы, платежи и приёмка.
//
// Суммы позиций — USD; totalRUB/unitRUB фиксируются по курсу на момент
// создания заказа (курс может быть передан явно или взяться из платежа).
// Приёмка увеличивает остаток на выбранном складе и пишет StockTransaction.

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { nextPurchaseOrderNumber } from "@/lib/purchase-number";
import { computeDeliveryDays } from "@/lib/shipments";
import { applyStockDelta } from "@/lib/stock";
import type {
  CreatePurchaseOrderInput,
  PurchaseOrderStatus,
  RecordPaymentInput,
  UpdatePurchaseOrderInput,
} from "@/lib/validation";

export const PURCHASE_ORDER_INCLUDE = {
  supplier: { select: { id: true, name: true, country: true, status: true } },
  supplierAddress: true,
  warehouse: { select: { id: true, name: true, kind: true } },
  items: true,
  payments: { orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }] },
  deliveryEvents: { orderBy: { occurredAt: "desc" } },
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

const SHIPPED_STATUSES: ReadonlySet<string> = new Set([
  "shipped_to_forwarder",
  "at_forwarder",
  "shipped_to_store",
]);

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

interface OrderSupplier {
  id: string;
  country: string;
  defaultForwarderId: string | null;
}

interface OrderForwarderAddress {
  id: string;
  country: string;
  label: string;
  address: string;
  recipient: string;
  phone: string;
  forwarder: { id: string; name: string };
}

async function loadOrderSupplier(supplierId: string): Promise<OrderSupplier> {
  const supplier = await db.supplier.findUnique({
    where: { id: supplierId },
    select: { id: true, country: true, defaultForwarderId: true },
  });
  if (!supplier) throw notFound("SUPPLIER_NOT_FOUND", "Поставщик не найден");
  return supplier;
}

async function validateSupplierAddressForOrder(
  supplierId: string,
  supplierAddressId: string,
): Promise<void> {
  const address = await db.supplierAddress.findFirst({
    where: { id: supplierAddressId, supplierId },
    select: { id: true },
  });
  if (!address) throw badRequest("ADDRESS_NOT_FOUND", "Адрес поставщика не найден");
}

async function loadOrderForwarderAddress(
  supplier: OrderSupplier,
  forwarderAddressId: string,
): Promise<OrderForwarderAddress> {
  const found = await db.forwarderAddress.findUnique({
    where: { id: forwarderAddressId },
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
  return found;
}

async function snapshotForwarderAddress(
  tx: Prisma.TransactionClient,
  supplierId: string,
  forwarderAddress: OrderForwarderAddress,
): Promise<string> {
  const existing = await tx.supplierAddress.findFirst({
    where: {
      supplierId,
      country: forwarderAddress.country,
      address: forwarderAddress.address,
      recipient: forwarderAddress.recipient,
      phone: forwarderAddress.phone,
    },
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await tx.supplierAddress.create({
    data: {
      supplierId,
      country: forwarderAddress.country,
      label:
        forwarderAddress.label.trim() || `Форвардер: ${forwarderAddress.forwarder.name}`,
      address: forwarderAddress.address,
      recipient: forwarderAddress.recipient,
      phone: forwarderAddress.phone,
      isDefault: false,
    },
    select: { id: true },
  });
  return created.id;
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
  const shippedAt =
    SHIPPED_STATUSES.has(status) || status === "received" ? now : null;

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
          supplierOrderNumber: input.supplierOrderNumber ?? null,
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
          shippedAt,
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

export async function updatePurchaseOrder(
  id: string,
  input: UpdatePurchaseOrderInput,
): Promise<PurchaseOrderView> {
  const existing = await db.purchaseOrder.findUnique({
    where: { id },
    include: { items: true },
  });
  if (!existing) throw notFound("ORDER_NOT_FOUND", "Заказ поставщику не найден");

  const nextSupplierId = input.supplierId ?? existing.supplierId;
  const supplier = await loadOrderSupplier(nextSupplierId);

  let forwarderAddress: OrderForwarderAddress | null = null;
  let nextSupplierAddressId: string | null | undefined;
  if (input.forwarderAddressId) {
    forwarderAddress = await loadOrderForwarderAddress(supplier, input.forwarderAddressId);
  } else if (input.supplierAddressId !== undefined) {
    if (input.supplierAddressId === null) {
      nextSupplierAddressId = null;
    } else {
      await validateSupplierAddressForOrder(nextSupplierId, input.supplierAddressId);
      nextSupplierAddressId = input.supplierAddressId;
    }
  } else if (input.supplierId && input.supplierId !== existing.supplierId) {
    nextSupplierAddressId = null;
  }

  if (input.warehouseId) {
    const warehouse = await db.warehouse.findUnique({
      where: { id: input.warehouseId },
      select: { id: true },
    });
    if (!warehouse) throw notFound("WAREHOUSE_NOT_FOUND", "Склад не найден");
  }

  if (input.items) {
    const existingById = new Map(existing.items.map((item) => [item.id, item]));
    const seen = new Set<string>();
    for (const item of input.items) {
      if (!item.id) continue;
      const previous = existingById.get(item.id);
      if (!previous) throw badRequest("ITEM_NOT_FOUND", "Позиция не найдена в заказе");
      if (seen.has(item.id)) throw badRequest("ITEM_DUPLICATE", "Позиция указана дважды");
      seen.add(item.id);
      if (item.quantity < previous.receivedQuantity) {
        throw conflict(
          "ITEM_RECEIVED_QUANTITY",
          "Нельзя уменьшить количество ниже уже принятого",
        );
      }
    }
    for (const previous of existing.items) {
      if (!seen.has(previous.id) && previous.receivedQuantity > 0) {
        throw conflict(
          "ORDER_HAS_RECEIVED_ITEMS",
          "Нельзя удалить принятую позицию из заказа",
        );
      }
    }
  }

  const nextRate =
    input.exchangeRate !== undefined ? input.exchangeRate : existing.exchangeRate;
  const nextShippingUSD =
    input.shippingUSD !== undefined ? input.shippingUSD : existing.shippingUSD;
  const now = new Date();

  return db.$transaction(async (tx) => {
    let supplierAddressId = nextSupplierAddressId;
    if (forwarderAddress) {
      supplierAddressId = await snapshotForwarderAddress(tx, nextSupplierId, forwarderAddress);
    }

    if (input.items) {
      const keepIds = new Set(
        input.items.map((item) => item.id).filter((itemId): itemId is string => Boolean(itemId)),
      );
      for (const previous of existing.items) {
        if (!keepIds.has(previous.id)) {
          await tx.purchaseOrderItem.delete({ where: { id: previous.id } });
        }
      }
      for (const item of input.items) {
        const itemTotalUSD = item.unitUSD * item.quantity;
        if (itemTotalUSD > MAX_AMOUNT) {
          throw badRequest("TOTAL_TOO_BIG", "Сумма позиции слишком велика");
        }
        const itemData = {
          productId: item.productId,
          name: item.name,
          sourceCodes: item.sourceCodes,
          quantity: item.quantity,
          unitUSD: item.unitUSD,
          totalUSD: itemTotalUSD,
          comment: item.comment,
        };
        if (item.id) {
          await tx.purchaseOrderItem.update({ where: { id: item.id }, data: itemData });
        } else {
          await tx.purchaseOrderItem.create({
            data: { purchaseOrderId: id, ...itemData, receivedQuantity: 0 },
          });
        }
      }
    }

    const itemsNow = await tx.purchaseOrderItem.findMany({ where: { purchaseOrderId: id } });
    let subtotalUSD = 0;
    for (const item of itemsNow) {
      const itemTotalUSD = item.unitUSD * item.quantity;
      subtotalUSD += itemTotalUSD;
      const unitRUB = nextRate === null ? 0 : Math.round(item.unitUSD * nextRate);
      const totalRUB = nextRate === null ? 0 : Math.round(itemTotalUSD * nextRate);
      if (unitRUB > MAX_AMOUNT || totalRUB > MAX_AMOUNT || itemTotalUSD > MAX_AMOUNT) {
        throw badRequest("TOTAL_TOO_BIG", "Сумма позиции слишком велика");
      }
      if (
        item.totalUSD !== itemTotalUSD ||
        item.unitRUB !== unitRUB ||
        item.totalRUB !== totalRUB
      ) {
        await tx.purchaseOrderItem.update({
          where: { id: item.id },
          data: { totalUSD: itemTotalUSD, unitRUB, totalRUB },
        });
      }
    }
    const totalUSD = subtotalUSD + nextShippingUSD;
    if (!Number.isSafeInteger(subtotalUSD) || totalUSD > MAX_AMOUNT) {
      throw badRequest("TOTAL_TOO_BIG", "Сумма заказа слишком велика");
    }

    const status = input.status ?? existing.status;
    const data: Prisma.PurchaseOrderUncheckedUpdateInput = {
      status,
      subtotalUSD,
      totalUSD,
      shippingUSD: nextShippingUSD,
      ...(input.supplierId !== undefined ? { supplierId: input.supplierId } : {}),
      ...(supplierAddressId !== undefined ? { supplierAddressId } : {}),
      ...(input.warehouseId !== undefined ? { warehouseId: input.warehouseId } : {}),
      ...(input.supplierOrderNumber !== undefined
        ? { supplierOrderNumber: input.supplierOrderNumber }
        : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.exchangeRate !== undefined ? { exchangeRate: input.exchangeRate } : {}),
      ...(input.exchangeRateSource !== undefined
        ? { exchangeRateSource: input.exchangeRateSource }
        : {}),
      ...(input.expectedAt !== undefined ? { expectedAt: input.expectedAt } : {}),
      ...(input.comment !== undefined ? { comment: input.comment } : {}),
    };
    if (input.paidAt !== undefined) data.paidAt = input.paidAt;
    else if (status === "paid" && existing.paidAt === null) data.paidAt = now;
    if (SHIPPED_STATUSES.has(status) && existing.shippedAt === null) data.shippedAt = now;
    if (status === "received" && existing.receivedAt === null) data.receivedAt = now;
    if (status !== "draft" && status !== "cancelled" && existing.orderedAt === null) {
      data.orderedAt = now;
    }

    return tx.purchaseOrder.update({
      where: { id },
      data,
      include: PURCHASE_ORDER_INCLUDE,
    });
  });
}

export async function deletePurchaseOrder(id: string): Promise<void> {
  const existing = await db.purchaseOrder.findUnique({
    where: { id },
    include: {
      items: { select: { receivedQuantity: true } },
      payments: { select: { id: true } },
      shipments: { select: { id: true } },
    },
  });
  if (!existing) throw notFound("ORDER_NOT_FOUND", "Заказ поставщику не найден");
  if (existing.items.some((item) => item.receivedQuantity > 0)) {
    throw conflict(
      "ORDER_HAS_RECEIVED_ITEMS",
      "Нельзя удалить заказ с принятыми позициями",
    );
  }
  const stockCount = await db.stockTransaction.count({ where: { purchaseOrderId: id } });
  if (stockCount > 0) {
    throw conflict("ORDER_HAS_STOCK", "Нельзя удалить заказ: по нему есть движения остатков");
  }
  if (existing.payments.length > 0) {
    throw conflict("ORDER_HAS_PAYMENTS", "Нельзя удалить заказ: по нему уже есть платежи");
  }
  if (existing.shipments.length > 0) {
    throw conflict("ORDER_HAS_SHIPMENTS", "Нельзя удалить заказ: по нему уже есть отправки");
  }
  await db.purchaseOrder.delete({ where: { id } });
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

  if (SHIPPED_STATUSES.has(input.status) && existing.shippedAt === null) {
    data.shippedAt = now;
  }

  if (input.expectedAt !== undefined) data.expectedAt = input.expectedAt;

  if (input.receivedAt !== undefined) data.receivedAt = input.receivedAt;
  else if (input.status === "received" && existing.receivedAt === null) data.receivedAt = now;

  if (input.exchangeRate !== undefined) data.exchangeRate = input.exchangeRate;
  if (input.exchangeRateSource !== undefined) data.exchangeRateSource = input.exchangeRateSource;
  if (input.comment !== undefined) data.comment = input.comment;

  return db.$transaction(async (tx) => {
    if (input.status === "received") {
      const receivedAt = input.receivedAt ?? new Date();
      await markOrderShipmentsDelivered(tx, id, receivedAt);
    }
    return tx.purchaseOrder.update({
      where: { id },
      data,
      include: PURCHASE_ORDER_INCLUDE,
    });
  });
}

/** Приёмка заказа закрывает его отправки: статус «доставлено» и дата получения. */
async function markOrderShipmentsDelivered(
  tx: Prisma.TransactionClient,
  orderId: string,
  receivedAt: Date,
): Promise<void> {
  const shipments = await tx.shipment.findMany({
    where: { purchaseOrderId: orderId },
    select: { id: true, sentAt: true, deliveryDays: true },
  });
  for (const shipment of shipments) {
    await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        status: "delivered",
        receivedAt,
        deliveryDays:
          computeDeliveryDays(shipment.sentAt, receivedAt) ?? shipment.deliveryDays,
      },
    });
  }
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
    const fullyPaid = paidUSD >= order.totalUSD;
    const nextStatus =
      fullyPaid && (order.status === "draft" || order.status === "ordered")
        ? "paid"
        : order.status;

    const updated = await tx.purchaseOrder.update({
      where: { id: orderId },
      data: {
        paidUSD,
        status: nextStatus,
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

    const receivedAt = input.receivedAt ?? new Date();
    if (allReceived) {
      await markOrderShipmentsDelivered(tx, orderId, receivedAt);
    }

    return tx.purchaseOrder.update({
      where: { id: orderId },
      data: allReceived ? { status: "received", receivedAt } : {},
      include: PURCHASE_ORDER_INCLUDE,
    });
  });
}
