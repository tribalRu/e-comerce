// Поставщики: справочник с адресами приёма заказов и защитой от удаления
// при наличии заказов (история хранится в PurchaseOrder).

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { conflict, notFound } from "@/lib/errors";
import type { AddressInput, SupplierInput, SupplierUpdateInput } from "@/lib/validation";

const supplierInclude = {
  addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] },
  _count: { select: { orders: true } },
} satisfies Prisma.SupplierInclude;

export type SupplierView = Prisma.SupplierGetPayload<{ include: typeof supplierInclude }>;

export function normalizeAddresses(list: AddressInput[]) {
  if (list.length === 0) return [];
  const found = list.findIndex((address) => address.isDefault);
  const defaultIndex = found === -1 ? 0 : found;
  return list.map((address, index) => ({
    country: address.country,
    label: address.label ?? "",
    address: address.address,
    recipient: address.recipient ?? "",
    phone: address.phone ?? "",
    isDefault: index === defaultIndex,
  }));
}

export async function listSuppliers(): Promise<SupplierView[]> {
  return db.supplier.findMany({
    include: supplierInclude,
    orderBy: { name: "asc" },
  });
}

export async function createSupplier(input: SupplierInput): Promise<SupplierView> {
  const existing = await db.supplier.findUnique({ where: { name: input.name } });
  if (existing) {
    throw conflict("SUPPLIER_EXISTS", "Поставщик с таким названием уже есть");
  }
  return db.$transaction(async (tx) => {
    const supplier = await tx.supplier.create({
      data: {
        name: input.name,
        country: input.country,
        status: input.status,
        comment: input.comment,
        ...(input.addresses && input.addresses.length > 0
          ? { addresses: { create: normalizeAddresses(input.addresses) } }
          : {}),
      },
    });
    return tx.supplier.findUniqueOrThrow({
      where: { id: supplier.id },
      include: supplierInclude,
    });
  });
}

export async function updateSupplier(
  id: string,
  input: SupplierUpdateInput,
): Promise<SupplierView> {
  const existing = await db.supplier.findUnique({ where: { id } });
  if (!existing) throw notFound("SUPPLIER_NOT_FOUND", "Поставщик не найден");

  if (input.name && input.name !== existing.name) {
    const duplicate = await db.supplier.findUnique({ where: { name: input.name } });
    if (duplicate) {
      throw conflict("SUPPLIER_EXISTS", "Поставщик с таким названием уже есть");
    }
  }

  return db.$transaction(async (tx) => {
    if (input.addresses !== undefined) {
      await tx.supplierAddress.deleteMany({ where: { supplierId: id } });
    }
    await tx.supplier.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.country !== undefined ? { country: input.country } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.comment !== undefined ? { comment: input.comment } : {}),
        ...(input.addresses !== undefined && input.addresses.length > 0
          ? { addresses: { create: normalizeAddresses(input.addresses) } }
          : {}),
      },
    });
    return tx.supplier.findUniqueOrThrow({ where: { id }, include: supplierInclude });
  });
}

export async function deleteSupplier(id: string): Promise<void> {
  const existing = await db.supplier.findUnique({ where: { id } });
  if (!existing) throw notFound("SUPPLIER_NOT_FOUND", "Поставщик не найден");

  const active = await db.purchaseOrder.count({
    where: {
      supplierId: id,
      status: { notIn: ["received", "cancelled"] },
    },
  });
  if (active > 0) {
    throw conflict(
      "SUPPLIER_HAS_ACTIVE_ORDERS",
      "Нельзя удалить поставщика с активными заказами",
    );
  }
  const total = await db.purchaseOrder.count({ where: { supplierId: id } });
  if (total > 0) {
    throw conflict(
      "SUPPLIER_HAS_ORDERS",
      "Нельзя удалить поставщика: в истории есть заказы — переведите его в «Приостановлен»",
    );
  }
  await db.supplier.delete({ where: { id } });
}
