// Остатки на складах: настройка, перемещение, приёмка и журнал транзакций.
//
// Остаток — пара (productId, warehouseId). Количество меняется только через
// applyStockDelta внутри транзакции; каждое изменение пишется в StockTransaction.
// Доступно = quantity - reserved (резерв под заказы не продаётся).

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";

export const STOCK_TRANSACTION_KINDS = [
  "receive",
  "sell",
  "adjust",
  "transfer",
  "reserve",
  "release",
] as const;
export type StockTransactionKind = (typeof STOCK_TRANSACTION_KINDS)[number];

export type DbClient = Prisma.TransactionClient;

export interface StockWarehouseView {
  id: string;
  name: string;
  kind: string;
  status: string;
}

export interface StockView {
  id: string;
  productId: number;
  warehouseId: string;
  quantity: number;
  reserved: number;
  available: number;
  warehouse: StockWarehouseView;
}

export interface StockSummary {
  productId: number;
  /** true — товар учитывается в сервисе закупок (есть хотя бы одна запись Stock) */
  tracked: boolean;
  /** Суммарно доступно на складах (quantity - reserved), не меньше нуля */
  available: number;
  stocks: StockView[];
}

export async function ensureWarehouse(
  client: DbClient,
  warehouseId: string,
): Promise<{ id: string; name: string }> {
  const warehouse = await client.warehouse.findUnique({
    where: { id: warehouseId },
    select: { id: true, name: true },
  });
  if (!warehouse) throw notFound("WAREHOUSE_NOT_FOUND", "Склад не найден");
  return warehouse;
}

function toStockView(
  row: Prisma.StockGetPayload<{ include: { warehouse: { select: { id: true; name: true; kind: true; status: true } } } }>,
): StockView {
  return {
    id: row.id,
    productId: row.productId,
    warehouseId: row.warehouseId,
    quantity: row.quantity,
    reserved: row.reserved,
    available: Math.max(0, row.quantity - row.reserved),
    warehouse: row.warehouse,
  };
}

export async function listStock(input?: {
  productId?: number;
  warehouseId?: string;
}): Promise<StockView[]> {
  const rows = await db.stock.findMany({
    where: {
      ...(input?.productId !== undefined ? { productId: input.productId } : {}),
      ...(input?.warehouseId ? { warehouseId: input.warehouseId } : {}),
    },
    include: { warehouse: { select: { id: true, name: true, kind: true, status: true } } },
    orderBy: [{ productId: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(toStockView);
}

export async function getStockSummary(input: {
  productId: number;
  warehouseId?: string;
}): Promise<StockSummary> {
  const rows = await db.stock.findMany({
    where: {
      productId: input.productId,
      ...(input.warehouseId ? { warehouseId: input.warehouseId } : {}),
    },
    include: { warehouse: { select: { id: true, name: true, kind: true, status: true } } },
    orderBy: { createdAt: "asc" },
  });
  const stocks = rows.map(toStockView);
  return {
    productId: input.productId,
    tracked: stocks.length > 0,
    available: stocks.reduce((sum, row) => sum + row.available, 0),
    stocks,
  };
}

export async function listStockTransactions(input?: {
  productId?: number;
  warehouseId?: string;
  limit?: number;
}) {
  const take = input?.limit && input.limit > 0 ? Math.min(input.limit, 500) : 100;
  return db.stockTransaction.findMany({
    where: {
      ...(input?.productId !== undefined ? { productId: input.productId } : {}),
      ...(input?.warehouseId ? { warehouseId: input.warehouseId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take,
  });
}

async function logTransaction(
  tx: DbClient,
  input: {
    productId: number;
    warehouseId: string;
    delta: number;
    kind: StockTransactionKind;
    purchaseOrderId?: string | null;
    note?: string;
  },
): Promise<void> {
  await tx.stockTransaction.create({
    data: {
      productId: input.productId,
      warehouseId: input.warehouseId,
      delta: input.delta,
      kind: input.kind,
      purchaseOrderId: input.purchaseOrderId ?? null,
      note: input.note ?? "",
    },
  });
}

/**
 * Применить изменение количества в транзакции: создать запись Stock при
 * первом приходе или обновить существующую; ноль допустим (отметка, что товар
 * учитывается на складе). Отрицательный остаток запрещён.
 */
export async function applyStockDelta(
  tx: DbClient,
  input: {
    productId: number;
    warehouseId: string;
    delta: number;
    kind: StockTransactionKind;
    purchaseOrderId?: string | null;
    note?: string;
  },
): Promise<Prisma.StockGetPayload<Record<string, never>>> {
  await ensureWarehouse(tx, input.warehouseId);

  const existing = await tx.stock.findUnique({
    where: {
      productId_warehouseId: {
        productId: input.productId,
        warehouseId: input.warehouseId,
      },
    },
  });

  if (!existing) {
    if (input.delta < 0) {
      throw conflict("INSUFFICIENT_STOCK", "Недостаточно остатка на складе");
    }
    const created = await tx.stock.create({
      data: {
        productId: input.productId,
        warehouseId: input.warehouseId,
        quantity: input.delta,
      },
    });
    if (input.delta !== 0) {
      await logTransaction(tx, input);
    }
    return created;
  }

  const nextQuantity = existing.quantity + input.delta;
  if (nextQuantity < 0) {
    throw conflict("INSUFFICIENT_STOCK", "Недостаточно остатка на складе");
  }
  const updated = await tx.stock.update({
    where: { id: existing.id },
    data: { quantity: nextQuantity },
  });
  if (input.delta !== 0) {
    await logTransaction(tx, input);
  }
  return updated;
}

/** Установить остаток (и опционально резерв) на складе; первая настройка создаёт запись. */
export async function configureStock(input: {
  productId: number;
  warehouseId: string;
  quantity: number;
  reserved?: number;
  note?: string;
}): Promise<Prisma.StockGetPayload<Record<string, never>>> {
  return db.$transaction(async (tx) => {
    await ensureWarehouse(tx, input.warehouseId);

    const existing = await tx.stock.findUnique({
      where: {
        productId_warehouseId: {
          productId: input.productId,
          warehouseId: input.warehouseId,
        },
      },
    });

    if (!existing) {
      const reserved = input.reserved ?? 0;
      if (reserved > input.quantity) {
        throw badRequest("RESERVED_TOO_HIGH", "Резерв не может быть больше остатка");
      }
      const created = await tx.stock.create({
        data: {
          productId: input.productId,
          warehouseId: input.warehouseId,
          quantity: input.quantity,
          reserved,
        },
      });
      if (input.quantity !== 0) {
        await logTransaction(tx, {
          productId: input.productId,
          warehouseId: input.warehouseId,
          delta: input.quantity,
          kind: "adjust",
          note: input.note || "Начальный остаток",
        });
      }
      return created;
    }

    const reserved = input.reserved ?? existing.reserved;
    if (reserved > input.quantity) {
      throw badRequest("RESERVED_TOO_HIGH", "Резерв не может быть больше остатка");
    }
    const delta = input.quantity - existing.quantity;
    const updated = await tx.stock.update({
      where: { id: existing.id },
      data: { quantity: input.quantity, reserved },
    });
    if (delta !== 0) {
      await logTransaction(tx, {
        productId: input.productId,
        warehouseId: input.warehouseId,
        delta,
        kind: "adjust",
        note: input.note || "Ручная правка остатка",
      });
    } else if (reserved !== existing.reserved) {
      await logTransaction(tx, {
        productId: input.productId,
        warehouseId: input.warehouseId,
        delta: 0,
        kind: reserved > existing.reserved ? "reserve" : "release",
        note: input.note || `Резерв: ${existing.reserved} → ${reserved}`,
      });
    }
    return updated;
  });
}

/** Перемещение между складами: списание с отправителя и приход получателю. */
export async function transferStock(input: {
  productId: number;
  fromWarehouseId: string;
  toWarehouseId: string;
  quantity: number;
  note?: string;
}): Promise<{
  from: Prisma.StockGetPayload<Record<string, never>>;
  to: Prisma.StockGetPayload<Record<string, never>>;
}> {
  if (input.fromWarehouseId === input.toWarehouseId) {
    throw badRequest("SAME_WAREHOUSE", "Склады-отправитель и получатель должны различаться");
  }
  return db.$transaction(async (tx) => {
    await ensureWarehouse(tx, input.fromWarehouseId);
    await ensureWarehouse(tx, input.toWarehouseId);

    const source = await tx.stock.findUnique({
      where: {
        productId_warehouseId: {
          productId: input.productId,
          warehouseId: input.fromWarehouseId,
        },
      },
    });
    if (!source || source.quantity - source.reserved < input.quantity) {
      throw conflict("INSUFFICIENT_STOCK", "Недостаточно остатка на складе-отправителе");
    }

    const note = input.note || "Перемещение между складами";
    const from = await applyStockDelta(tx, {
      productId: input.productId,
      warehouseId: input.fromWarehouseId,
      delta: -input.quantity,
      kind: "transfer",
      note,
    });
    const to = await applyStockDelta(tx, {
      productId: input.productId,
      warehouseId: input.toWarehouseId,
      delta: input.quantity,
      kind: "transfer",
      note,
    });
    return { from, to };
  });
}
