// Логистические отправки: две ветки доставки закупки.
//   supplier  — Поставщик → склад Форвардера (зарубежная пересылка)
//   forwarder — Форвардер → Склад Магазина (доставка в РФ)
// Отслеживание ручное: статусы ставит админ (carrier/trackNumber готовы
// для будущей автоматизации).

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { notFound } from "@/lib/errors";
import type { UpdateShipmentInput } from "@/lib/validation";
import { SHIPMENT_STATUSES, type ShipmentStatus, type ShipmentType } from "@/lib/validation";

export const shipmentInclude = {
  purchaseOrder: { select: { id: true, number: true, status: true } },
  supplier: { select: { id: true, name: true } },
  forwarder: { select: { id: true, name: true } },
  fromWarehouse: { select: { id: true, name: true } },
  toWarehouse: { select: { id: true, name: true } },
} satisfies Prisma.ShipmentInclude;

export type ShipmentView = Prisma.ShipmentGetPayload<{ include: typeof shipmentInclude }>;

export interface CreateShipmentInput {
  type: ShipmentType;
  trackNumber?: string;
  carrier?: string;
  status?: ShipmentStatus;
  sentAt?: Date;
  expectedAt?: Date;
  receivedAt?: Date;
  deliveryDays?: number;
  notes?: string;
  purchaseOrderId?: string;
  supplierId?: string;
  forwarderId?: string;
  fromWarehouseId?: string;
  toWarehouseId?: string;
}

export interface TrackOrderInput extends UpdateShipmentInput {
  shipmentId?: string;
}

type DbClient = Prisma.TransactionClient;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Фактическое количество дней доставки по датам отправки и получения. */
export function computeDeliveryDays(
  sentAt: Date | null | undefined,
  receivedAt: Date | null | undefined,
): number | null {
  if (!sentAt || !receivedAt) return null;
  const diff = receivedAt.getTime() - sentAt.getTime();
  if (!Number.isFinite(diff)) return null;
  return Math.max(0, Math.round(diff / MS_PER_DAY));
}

async function ensureShipmentRefs(
  client: DbClient,
  input: {
    purchaseOrderId?: string | null;
    supplierId?: string | null;
    forwarderId?: string | null;
    fromWarehouseId?: string | null;
    toWarehouseId?: string | null;
  },
): Promise<void> {
  if (input.purchaseOrderId) {
    const order = await client.purchaseOrder.findUnique({
      where: { id: input.purchaseOrderId },
      select: { id: true },
    });
    if (!order) throw notFound("ORDER_NOT_FOUND", "Заказ поставщику не найден");
  }
  if (input.supplierId) {
    const supplier = await client.supplier.findUnique({
      where: { id: input.supplierId },
      select: { id: true },
    });
    if (!supplier) throw notFound("SUPPLIER_NOT_FOUND", "Поставщик не найден");
  }
  if (input.forwarderId) {
    const forwarder = await client.forwarder.findUnique({
      where: { id: input.forwarderId },
      select: { id: true },
    });
    if (!forwarder) throw notFound("FORWARDER_NOT_FOUND", "Форвардер не найден");
  }
  for (const warehouseId of [input.fromWarehouseId, input.toWarehouseId]) {
    if (!warehouseId) continue;
    const warehouse = await client.warehouse.findUnique({
      where: { id: warehouseId },
      select: { id: true },
    });
    if (!warehouse) throw notFound("WAREHOUSE_NOT_FOUND", "Склад не найден");
  }
}

export async function listShipments(input?: {
  type?: string;
  status?: string;
  purchaseOrderId?: string;
  limit?: number;
}): Promise<ShipmentView[]> {
  const where: Prisma.ShipmentWhereInput = {};
  if (input?.type === "supplier" || input?.type === "forwarder") where.type = input.type;
  if (input?.status && (SHIPMENT_STATUSES as readonly string[]).includes(input.status)) {
    where.status = input.status;
  }
  if (input?.purchaseOrderId) where.purchaseOrderId = input.purchaseOrderId;
  const take = input?.limit && input.limit > 0 ? Math.min(input.limit, 500) : 200;
  return db.shipment.findMany({
    where,
    include: shipmentInclude,
    orderBy: { createdAt: "desc" },
    take,
  });
}

export async function createShipment(input: CreateShipmentInput): Promise<ShipmentView> {
  await ensureShipmentRefs(db, input);
  const deliveryDays =
    input.deliveryDays ?? computeDeliveryDays(input.sentAt, input.receivedAt) ?? 0;
  return db.shipment.create({
    data: {
      type: input.type,
      trackNumber: input.trackNumber ?? "",
      carrier: input.carrier ?? "",
      status: input.status ?? "pending",
      sentAt: input.sentAt ?? null,
      expectedAt: input.expectedAt ?? null,
      receivedAt: input.receivedAt ?? null,
      deliveryDays,
      notes: input.notes ?? "",
      purchaseOrderId: input.purchaseOrderId ?? null,
      supplierId: input.supplierId ?? null,
      forwarderId: input.forwarderId ?? null,
      fromWarehouseId: input.fromWarehouseId ?? null,
      toWarehouseId: input.toWarehouseId ?? null,
    },
    include: shipmentInclude,
  });
}

async function applyShipmentUpdate(
  client: DbClient,
  existing: Prisma.ShipmentGetPayload<Record<string, never>>,
  input: UpdateShipmentInput,
): Promise<ShipmentView> {
  await ensureShipmentRefs(client, input);

  let sentAt = input.sentAt === undefined ? existing.sentAt : input.sentAt;
  const expectedAt = input.expectedAt === undefined ? existing.expectedAt : input.expectedAt;
  let receivedAt = input.receivedAt === undefined ? existing.receivedAt : input.receivedAt;
  const trackNumber = input.trackNumber ?? existing.trackNumber;
  const status =
    input.status ??
    (trackNumber.trim() !== "" && existing.status === "pending"
      ? "in_transit"
      : existing.status);

  const now = new Date();
  if (input.status === "in_transit" && !sentAt && input.sentAt !== null) sentAt = now;
  if (input.status === "delivered" && !receivedAt && input.receivedAt !== null) receivedAt = now;
  // Выдача трек-номера фиксирует дату отправки, если её ещё не задали.
  if (input.sentAt === undefined && trackNumber.trim() !== "" && sentAt === null) {
    sentAt = now;
  }

  const deliveryDays =
    input.deliveryDays ??
    computeDeliveryDays(sentAt, receivedAt) ??
    existing.deliveryDays;

  const data: Prisma.ShipmentUncheckedUpdateInput = {
    sentAt,
    expectedAt,
    receivedAt,
    deliveryDays,
    ...(input.type !== undefined ? { type: input.type } : {}),
    ...(input.trackNumber !== undefined ? { trackNumber: input.trackNumber } : {}),
    ...(input.carrier !== undefined ? { carrier: input.carrier } : {}),
    status,
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    ...(input.purchaseOrderId !== undefined ? { purchaseOrderId: input.purchaseOrderId } : {}),
    ...(input.supplierId !== undefined ? { supplierId: input.supplierId } : {}),
    ...(input.forwarderId !== undefined ? { forwarderId: input.forwarderId } : {}),
    ...(input.fromWarehouseId !== undefined ? { fromWarehouseId: input.fromWarehouseId } : {}),
    ...(input.toWarehouseId !== undefined ? { toWarehouseId: input.toWarehouseId } : {}),
  };

  return client.shipment.update({
    where: { id: existing.id },
    data,
    include: shipmentInclude,
  });
}

export async function updateShipment(
  id: string,
  input: UpdateShipmentInput,
): Promise<ShipmentView> {
  const existing = await db.shipment.findUnique({ where: { id } });
  if (!existing) throw notFound("SHIPMENT_NOT_FOUND", "Отправка не найдена");
  return applyShipmentUpdate(db, existing, input);
}

export async function deleteShipment(id: string): Promise<void> {
  const existing = await db.shipment.findUnique({ where: { id } });
  if (!existing) throw notFound("SHIPMENT_NOT_FOUND", "Отправка не найдена");
  await db.shipment.delete({ where: { id } });
}

/** Отправки заказа поставщику (для GET /orders/[id]/shipment). */
export async function getOrderShipments(orderId: string): Promise<ShipmentView[]> {
  const order = await db.purchaseOrder.findUnique({
    where: { id: orderId },
    select: { id: true },
  });
  if (!order) throw notFound("ORDER_NOT_FOUND", "Заказ поставщику не найден");
  return db.shipment.findMany({
    where: { purchaseOrderId: orderId },
    include: shipmentInclude,
    orderBy: [{ sentAt: "asc" }, { createdAt: "asc" }],
  });
}

/**
 * Обновить отслеживание заказа: по shipmentId, по последней отправке нужного
 * типа или создать новую отправку supplier/forwarder, привязанную к заказу.
 * Выдача трек-номера переводит заказ на этап «Отправлен».
 */
export async function trackOrderShipment(
  orderId: string,
  input: TrackOrderInput,
): Promise<ShipmentView> {
  return db.$transaction(async (tx) => {
    const order = await tx.purchaseOrder.findUnique({
      where: { id: orderId },
      select: { id: true, warehouseId: true, status: true, shippedAt: true },
    });
    if (!order) throw notFound("ORDER_NOT_FOUND", "Заказ поставщику не найден");

    const { shipmentId, ...update } = input;
    let shipment: ShipmentView;

    if (shipmentId) {
      const existing = await tx.shipment.findFirst({
        where: { id: shipmentId, purchaseOrderId: orderId },
      });
      if (!existing) throw notFound("SHIPMENT_NOT_FOUND", "Отправка не найдена");
      shipment = await applyShipmentUpdate(tx, existing, update);
    } else {
      const existing = await tx.shipment.findFirst({
        where: {
          purchaseOrderId: orderId,
          ...(update.type ? { type: update.type } : {}),
        },
        orderBy: { createdAt: "desc" },
      });
      if (existing) {
        shipment = await applyShipmentUpdate(tx, existing, update);
      } else {
        const created = await tx.shipment.create({
          data: {
            type: update.type ?? "supplier",
            purchaseOrderId: orderId,
            toWarehouseId:
              update.toWarehouseId === undefined
                ? order.warehouseId ?? null
                : update.toWarehouseId,
          },
        });
        shipment = await applyShipmentUpdate(tx, created, update);
      }
    }

    if (
      shipment.trackNumber.trim() !== "" &&
      (order.status === "draft" || order.status === "ordered" || order.status === "paid")
    ) {
      await tx.purchaseOrder.update({
        where: { id: orderId },
        data: {
          status: "shipped_to_forwarder",
          shippedAt: order.shippedAt ?? shipment.sentAt ?? new Date(),
        },
      });
    }

    return shipment;
  });
}
