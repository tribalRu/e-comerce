// Форвардеры: справочник организаций-получателей за границей (с адресами приёма).
// В отличие от поставщиков, отправки ссылаются на форвардера с onDelete SetNull,
// поэтому удаление безопасно для истории.

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { conflict, notFound } from "@/lib/errors";
import { normalizeAddresses } from "@/lib/suppliers";
import type { AddressInput, UpdateForwarderInput } from "@/lib/validation";

const forwarderInclude = {
  addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] },
  _count: { select: { shipments: true } },
} satisfies Prisma.ForwarderInclude;

export type ForwarderView = Prisma.ForwarderGetPayload<{ include: typeof forwarderInclude }>;

export interface CreateForwarderInput {
  name: string;
  country: string;
  status: string;
  comment: string;
  addresses?: AddressInput[];
}

export async function listForwarders(): Promise<ForwarderView[]> {
  return db.forwarder.findMany({
    include: forwarderInclude,
    orderBy: { name: "asc" },
  });
}

export async function createForwarder(input: CreateForwarderInput): Promise<ForwarderView> {
  const existing = await db.forwarder.findUnique({ where: { name: input.name } });
  if (existing) {
    throw conflict("FORWARDER_EXISTS", "Форвардер с таким названием уже есть");
  }
  return db.$transaction(async (tx) => {
    const forwarder = await tx.forwarder.create({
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
    return tx.forwarder.findUniqueOrThrow({
      where: { id: forwarder.id },
      include: forwarderInclude,
    });
  });
}

export async function updateForwarder(
  id: string,
  input: UpdateForwarderInput,
): Promise<ForwarderView> {
  const existing = await db.forwarder.findUnique({ where: { id } });
  if (!existing) throw notFound("FORWARDER_NOT_FOUND", "Форвардер не найден");

  if (input.name && input.name !== existing.name) {
    const duplicate = await db.forwarder.findUnique({ where: { name: input.name } });
    if (duplicate) {
      throw conflict("FORWARDER_EXISTS", "Форвардер с таким названием уже есть");
    }
  }

  return db.$transaction(async (tx) => {
    if (input.addresses !== undefined) {
      await tx.forwarderAddress.deleteMany({ where: { forwarderId: id } });
    }
    await tx.forwarder.update({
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
    return tx.forwarder.findUniqueOrThrow({ where: { id }, include: forwarderInclude });
  });
}

export async function deleteForwarder(id: string): Promise<void> {
  const existing = await db.forwarder.findUnique({ where: { id } });
  if (!existing) throw notFound("FORWARDER_NOT_FOUND", "Форвардер не найден");
  await db.forwarder.delete({ where: { id } });
}
