// Поставщики: справочник с «форвардером по умолчанию» и защитой от удаления
// при наличии заказов (история хранится в PurchaseOrder).
//
// Адрес приёма заказов поставщика — снимок адреса по умолчанию выбранного
// форвардера (SupplierAddress). При смене форвардера/его адреса снимок
// синхронизируется в forwarders.ts.

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import type { AddressInput, SupplierInput, SupplierUpdateInput } from "@/lib/validation";

const supplierInclude = {
  addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] },
  defaultForwarder: {
    select: {
      id: true,
      name: true,
      country: true,
      addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }] },
    },
  },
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

export interface ForwarderAddressRow {
  country: string;
  label: string;
  address: string;
  recipient: string;
  phone: string;
  isDefault: boolean;
}

export interface ForwarderAddressSnapshot {
  forwarderAddressId: string;
  row: ForwarderAddressRow;
}

/**
 * Снимок адреса форвардера: выбранный адрес, если он есть у форвардера,
 * иначе основной (первый в отсортированном списке). Null — у форвардера нет адресов.
 */
export function forwarderAddressSnapshot(
  forwarder: {
    name: string;
    addresses: Array<{
      id: string;
      country: string;
      label: string;
      address: string;
      recipient: string;
      phone: string;
      isDefault: boolean;
    }>;
  },
  forwarderAddressId?: string | null,
): ForwarderAddressSnapshot | null {
  if (forwarder.addresses.length === 0) return null;
  const chosen =
    (forwarderAddressId
      ? forwarder.addresses.find((address) => address.id === forwarderAddressId)
      : undefined) ?? forwarder.addresses[0];
  return {
    forwarderAddressId: chosen.id,
    row: {
      country: chosen.country,
      label: chosen.label || `Форвардер: ${forwarder.name}`,
      address: chosen.address,
      recipient: chosen.recipient,
      phone: chosen.phone,
      isDefault: true,
    },
  };
}

export async function loadForwarderAddressSnapshot(
  client: Prisma.TransactionClient,
  forwarderId: string,
  forwarderAddressId?: string | null,
): Promise<ForwarderAddressSnapshot> {
  const forwarder = await client.forwarder.findUnique({
    where: { id: forwarderId },
    include: {
      addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }] },
    },
  });
  if (!forwarder) throw notFound("FORWARDER_NOT_FOUND", "Форвардер не найден");
  if (
    forwarderAddressId &&
    !forwarder.addresses.some((address) => address.id === forwarderAddressId)
  ) {
    throw badRequest(
      "FORWARDER_ADDRESS_NOT_FOUND",
      "Выбранный адрес не принадлежит этому форвардеру",
    );
  }
  const snapshot = forwarderAddressSnapshot(forwarder, forwarderAddressId);
  if (!snapshot) {
    throw badRequest(
      "FORWARDER_NO_ADDRESS",
      "У выбранного форвардера нет адреса — добавьте его в разделе «Форвардеры»",
    );
  }
  return snapshot;
}

export async function listSuppliers(): Promise<SupplierView[]> {
  return db.supplier.findMany({
    include: supplierInclude,
    orderBy: { name: "asc" },
  });
}

export async function createSupplier(input: SupplierInput): Promise<SupplierView> {
  const existing = await db.supplier.findUnique({
    where: { name_country: { name: input.name, country: input.country } },
  });
  if (existing) {
    throw conflict("SUPPLIER_EXISTS", "Поставщик с таким названием уже есть в этой стране");
  }

  return db.$transaction(async (tx) => {
    const defaultForwarderId = input.defaultForwarderId ?? null;
    let addressRows: ForwarderAddressRow[] = [];
    let defaultForwarderAddressId: string | null = null;
    if (defaultForwarderId) {
      const snapshot = await loadForwarderAddressSnapshot(
        tx,
        defaultForwarderId,
        input.defaultForwarderAddressId,
      );
      addressRows = [snapshot.row];
      defaultForwarderAddressId = snapshot.forwarderAddressId;
    } else if (input.addresses && input.addresses.length > 0) {
      addressRows = normalizeAddresses(input.addresses);
    }

    const supplier = await tx.supplier.create({
      data: {
        name: input.name,
        country: input.country,
        status: input.status,
        comment: input.comment,
        defaultForwarderId,
        defaultForwarderAddressId,
        ...(addressRows.length > 0 ? { addresses: { create: addressRows } } : {}),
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

  const nextName = input.name ?? existing.name;
  const nextCountry = input.country ?? existing.country;
  if (nextName !== existing.name || nextCountry !== existing.country) {
    const duplicate = await db.supplier.findUnique({
      where: { name_country: { name: nextName, country: nextCountry } },
    });
    if (duplicate && duplicate.id !== id) {
      throw conflict("SUPPLIER_EXISTS", "Поставщик с таким названием уже есть в этой стране");
    }
  }

  return db.$transaction(async (tx) => {
    const forwarderTouched =
      input.defaultForwarderId !== undefined || input.defaultForwarderAddressId !== undefined;
    let addressRows: ForwarderAddressRow[] | undefined;
    let defaultForwarderAddressId = existing.defaultForwarderAddressId;

    if (forwarderTouched) {
      const nextForwarderId =
        input.defaultForwarderId !== undefined
          ? input.defaultForwarderId
          : existing.defaultForwarderId;
      if (nextForwarderId) {
        const nextAddressId =
          input.defaultForwarderAddressId !== undefined
            ? input.defaultForwarderAddressId
            : input.defaultForwarderId !== undefined
              ? null
              : existing.defaultForwarderAddressId;
        const snapshot = await loadForwarderAddressSnapshot(
          tx,
          nextForwarderId,
          nextAddressId,
        );
        addressRows = [snapshot.row];
        defaultForwarderAddressId = snapshot.forwarderAddressId;
      } else {
        // Связь с форвардером снята — прежний адрес-снимок больше не актуален
        addressRows = [];
        defaultForwarderAddressId = null;
      }
    } else if (input.addresses !== undefined) {
      addressRows = normalizeAddresses(input.addresses);
    }

    if (addressRows !== undefined) {
      await tx.supplierAddress.deleteMany({ where: { supplierId: id } });
    }

    await tx.supplier.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.country !== undefined ? { country: input.country } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.comment !== undefined ? { comment: input.comment } : {}),
        ...(input.defaultForwarderId !== undefined
          ? { defaultForwarderId: input.defaultForwarderId }
          : {}),
        ...(forwarderTouched ? { defaultForwarderAddressId } : {}),
        ...(addressRows !== undefined && addressRows.length > 0
          ? { addresses: { create: addressRows } }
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
