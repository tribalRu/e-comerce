// Форвардеры: справочник организаций-получателей за границей (с адресами приёма).
// Изменение адресов форвардера синхронизирует адреса-снимки у поставщиков,
// у которых он выбран «форвардером по умолчанию».

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { conflict, notFound } from "@/lib/errors";
import { forwarderAddressSnapshot } from "@/lib/suppliers";
import type { ForwarderAddressInput, UpdateForwarderInput } from "@/lib/validation";

const forwarderInclude = {
  addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }] },
  _count: { select: { shipments: true, defaultForSuppliers: true } },
} satisfies Prisma.ForwarderInclude;

export type ForwarderView = Prisma.ForwarderGetPayload<{ include: typeof forwarderInclude }>;

export interface CreateForwarderInput {
  name: string;
  country: string;
  status: string;
  comment: string;
  addresses?: ForwarderAddressInput[];
}

/** Строка адреса из структурированных полей (или старая плоская строка). */
function formatForwarderAddress(input: ForwarderAddressInput): string {
  const parts = [input.line1, input.line2, input.city, input.state, input.zip]
    .map((value) => (value ?? "").trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : (input.address ?? "").trim();
}

function normalizeForwarderAddresses(
  list: ForwarderAddressInput[],
  fallbackCountry: string,
) {
  if (list.length === 0) return [];
  const found = list.findIndex((address) => address.isDefault);
  const defaultIndex = found === -1 ? 0 : found;
  return list.map((address, index) => {
    const firstName = (address.firstName ?? "").trim();
    const lastName = (address.lastName ?? "").trim();
    return {
      country: (address.country ?? "").trim() || fallbackCountry.trim(),
      label: (address.label ?? "").trim(),
      firstName,
      lastName,
      city: (address.city ?? "").trim(),
      line1: (address.line1 ?? "").trim(),
      line2: (address.line2 ?? "").trim(),
      zip: (address.zip ?? "").trim(),
      state: (address.state ?? "").trim(),
      workDays: (address.workDays ?? "").trim(),
      workTimeFrom: (address.workTimeFrom ?? "").trim(),
      workTimeTo: (address.workTimeTo ?? "").trim(),
      address: formatForwarderAddress(address),
      recipient: `${firstName} ${lastName}`.trim() || (address.recipient ?? "").trim(),
      phone: (address.phone ?? "").trim(),
      isDefault: index === defaultIndex,
    };
  });
}

export async function listForwarders(): Promise<ForwarderView[]> {
  return db.forwarder.findMany({
    include: forwarderInclude,
    orderBy: { name: "asc" },
  });
}

export async function createForwarder(input: CreateForwarderInput): Promise<ForwarderView> {
  const existing = await db.forwarder.findUnique({
    where: { name_country: { name: input.name, country: input.country } },
  });
  if (existing) {
    throw conflict("FORWARDER_EXISTS", "Форвардер с таким названием уже есть в этой стране");
  }
  return db.$transaction(async (tx) => {
    const forwarder = await tx.forwarder.create({
      data: {
        name: input.name,
        country: input.country,
        status: input.status,
        comment: input.comment,
        ...(input.addresses && input.addresses.length > 0
          ? { addresses: { create: normalizeForwarderAddresses(input.addresses, input.country) } }
          : {}),
      },
    });
    const existingWarehouse = await tx.warehouse.findUnique({
      where: { name_country: { name: input.name, country: input.country } },
    });
    if (existingWarehouse) {
      await tx.warehouse.update({
        where: { id: existingWarehouse.id },
        data: { kind: "forwarder" },
      });
    } else {
      await tx.warehouse.create({
        data: {
          name: input.name,
          kind: "forwarder",
          country: input.country,
          address: "",
          status: "active",
        },
      });
    }
    return tx.forwarder.findUniqueOrThrow({
      where: { id: forwarder.id },
      include: forwarderInclude,
    });
  });
}

/** Перезаписать адрес-снимок у поставщиков, выбравших форвардера по умолчанию. */
async function syncSuppliersForForwarder(
  tx: Prisma.TransactionClient,
  forwarderId: string,
): Promise<void> {
  const forwarder = await tx.forwarder.findUnique({
    where: { id: forwarderId },
    include: {
      addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }] },
      defaultForSuppliers: {
        select: { id: true, defaultForwarderAddressId: true },
      },
    },
  });
  if (!forwarder || forwarder.defaultForSuppliers.length === 0) return;

  for (const supplier of forwarder.defaultForSuppliers) {
    // Выбранный поставщиком адрес мог быть удалён — тогда берём основной/первый
    const snapshot = forwarderAddressSnapshot(
      forwarder,
      supplier.defaultForwarderAddressId,
    );
    await tx.supplierAddress.deleteMany({ where: { supplierId: supplier.id } });
    if (snapshot) {
      await tx.supplierAddress.create({
        data: { supplierId: supplier.id, ...snapshot.row },
      });
    }
    await tx.supplier.update({
      where: { id: supplier.id },
      data: { defaultForwarderAddressId: snapshot?.forwarderAddressId ?? null },
    });
  }
}

export async function updateForwarder(
  id: string,
  input: UpdateForwarderInput,
): Promise<ForwarderView> {
  const existing = await db.forwarder.findUnique({ where: { id } });
  if (!existing) throw notFound("FORWARDER_NOT_FOUND", "Форвардер не найден");

  const nextName = input.name ?? existing.name;
  const nextCountry = input.country ?? existing.country;
  if (nextName !== existing.name || nextCountry !== existing.country) {
    const duplicate = await db.forwarder.findUnique({
      where: { name_country: { name: nextName, country: nextCountry } },
    });
    if (duplicate && duplicate.id !== id) {
      throw conflict("FORWARDER_EXISTS", "Форвардер с таким названием уже есть в этой стране");
    }
  }

  return db.$transaction(async (tx) => {
    await tx.forwarder.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.country !== undefined ? { country: input.country } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.comment !== undefined ? { comment: input.comment } : {}),
      },
    });
    if (input.addresses !== undefined) {
      // Сохраняем ID существующих адресов: на них ссылаются поставщики
      // (выбранный адрес форвардера) и синхронизация после правки.
      const existingAddresses = await tx.forwarderAddress.findMany({
        where: { forwarderId: id },
        select: { id: true },
      });
      const existingIds = new Set(existingAddresses.map((address) => address.id));
      const normalized = normalizeForwarderAddresses(
        input.addresses,
        input.country ?? existing.country,
      );
      const keptIds = new Set<string>();
      for (let index = 0; index < normalized.length; index += 1) {
        const row = normalized[index];
        const requestedId = input.addresses[index]?.id?.trim();
        if (requestedId && existingIds.has(requestedId) && !keptIds.has(requestedId)) {
          keptIds.add(requestedId);
          await tx.forwarderAddress.update({ where: { id: requestedId }, data: row });
        } else {
          await tx.forwarderAddress.create({ data: { forwarderId: id, ...row } });
        }
      }
      const removedIds = [...existingIds].filter((existingId) => !keptIds.has(existingId));
      if (removedIds.length > 0) {
        await tx.forwarderAddress.deleteMany({ where: { id: { in: removedIds } } });
      }
    }
    // Название попадает в подпись адреса-снимка, адреса — в сам снимок:
    // синхронизируем при любом изменении форвардера.
    await syncSuppliersForForwarder(tx, id);
    return tx.forwarder.findUniqueOrThrow({ where: { id }, include: forwarderInclude });
  });
}

export async function deleteForwarder(id: string): Promise<void> {
  const existing = await db.forwarder.findUnique({
    where: { id },
    include: { defaultForSuppliers: { select: { id: true } } },
  });
  if (!existing) throw notFound("FORWARDER_NOT_FOUND", "Форвардер не найден");
  await db.$transaction(async (tx) => {
    for (const supplier of existing.defaultForSuppliers) {
      await tx.supplierAddress.deleteMany({ where: { supplierId: supplier.id } });
      await tx.supplier.update({
        where: { id: supplier.id },
        data: { defaultForwarderAddressId: null },
      });
    }
    await tx.forwarder.delete({ where: { id } });
  });
}
