// Платёжные инструменты закупок: карты банков, PayPal-аккаунты, криптокошельки.
// Секреты не хранятся — только название и маска/идентификатор инструмента.

import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { conflict, notFound } from "@/lib/errors";
import type { PaymentMethod } from "@/lib/validation";

export type PaymentAccountView = Prisma.PaymentAccountGetPayload<Record<string, never>>;

export interface CreatePaymentAccountInput {
  name: string;
  kind: PaymentMethod;
  accountId?: string;
  currency?: string;
  isEnabled?: boolean;
  comment?: string;
}

export interface UpdatePaymentAccountInput {
  name?: string;
  kind?: PaymentMethod;
  accountId?: string;
  currency?: string;
  isEnabled?: boolean;
  comment?: string;
}

export async function listPaymentAccounts(): Promise<PaymentAccountView[]> {
  return db.paymentAccount.findMany({ orderBy: { name: "asc" } });
}

export async function createPaymentAccount(
  input: CreatePaymentAccountInput,
): Promise<PaymentAccountView> {
  const existing = await db.paymentAccount.findUnique({ where: { name: input.name } });
  if (existing) throw conflict("PAYMENT_ACCOUNT_EXISTS", "Инструмент с таким названием уже есть");
  return db.paymentAccount.create({
    data: {
      name: input.name,
      kind: input.kind,
      accountId: input.accountId ?? "",
      currency: input.currency ?? "USD",
      isEnabled: input.isEnabled ?? true,
      comment: input.comment ?? "",
    },
  });
}

export async function updatePaymentAccount(
  id: string,
  input: UpdatePaymentAccountInput,
): Promise<PaymentAccountView> {
  const existing = await db.paymentAccount.findUnique({ where: { id } });
  if (!existing) throw notFound("PAYMENT_ACCOUNT_NOT_FOUND", "Платёжный инструмент не найден");

  if (input.name && input.name !== existing.name) {
    const duplicate = await db.paymentAccount.findUnique({ where: { name: input.name } });
    if (duplicate) {
      throw conflict("PAYMENT_ACCOUNT_EXISTS", "Инструмент с таким названием уже есть");
    }
  }
  return db.paymentAccount.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      ...(input.accountId !== undefined ? { accountId: input.accountId } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}),
      ...(input.comment !== undefined ? { comment: input.comment } : {}),
    },
  });
}

export async function deletePaymentAccount(id: string): Promise<void> {
  const existing = await db.paymentAccount.findUnique({ where: { id } });
  if (!existing) throw notFound("PAYMENT_ACCOUNT_NOT_FOUND", "Платёжный инструмент не найден");
  await db.paymentAccount.delete({ where: { id } });
}
