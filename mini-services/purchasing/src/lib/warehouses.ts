// Склады остатков: справочник (Склад Магазина / Склад Форвардера и др.).
// Удалить склад с ненулевыми остатками нельзя — сначала обнулить или переместить.

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { conflict, notFound } from "@/lib/errors";
import type { CreateWarehouseInput, UpdateWarehouseInput } from "@/lib/validation";

const warehouseInclude = {
  _count: { select: { stock: true } },
} satisfies Prisma.WarehouseInclude;

export type WarehouseView = Prisma.WarehouseGetPayload<{ include: typeof warehouseInclude }>;

export async function listWarehouses(): Promise<WarehouseView[]> {
  return db.warehouse.findMany({
    include: warehouseInclude,
    orderBy: { createdAt: "asc" },
  });
}

export async function createWarehouse(input: CreateWarehouseInput): Promise<WarehouseView> {
  const existing = await db.warehouse.findUnique({
    where: { name_country: { name: input.name, country: input.country } },
  });
  if (existing) {
    throw conflict("WAREHOUSE_EXISTS", "Склад с таким названием уже есть в этой стране");
  }
  return db.warehouse.create({
    data: {
      name: input.name,
      kind: input.kind,
      country: input.country,
      address: input.address,
      status: input.status,
    },
    include: warehouseInclude,
  });
}

export async function updateWarehouse(
  id: string,
  input: UpdateWarehouseInput,
): Promise<WarehouseView> {
  const existing = await db.warehouse.findUnique({ where: { id } });
  if (!existing) throw notFound("WAREHOUSE_NOT_FOUND", "Склад не найден");

  const nextName = input.name ?? existing.name;
  const nextCountry = input.country ?? existing.country;
  if (nextName !== existing.name || nextCountry !== existing.country) {
    const duplicate = await db.warehouse.findUnique({
      where: { name_country: { name: nextName, country: nextCountry } },
    });
    if (duplicate && duplicate.id !== id) {
      throw conflict("WAREHOUSE_EXISTS", "Склад с таким названием уже есть в этой стране");
    }
  }
  return db.warehouse.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      ...(input.country !== undefined ? { country: input.country } : {}),
      ...(input.address !== undefined ? { address: input.address } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    },
    include: warehouseInclude,
  });
}

export async function deleteWarehouse(id: string): Promise<void> {
  const existing = await db.warehouse.findUnique({
    where: { id },
    include: { _count: { select: { stock: true } } },
  });
  if (!existing) throw notFound("WAREHOUSE_NOT_FOUND", "Склад не найден");
  if (existing._count.stock > 0) {
    throw conflict(
      "WAREHOUSE_HAS_STOCK",
      "На складе есть остатки — обнулите или переместите их перед удалением",
    );
  }
  await db.warehouse.delete({ where: { id } });
}
