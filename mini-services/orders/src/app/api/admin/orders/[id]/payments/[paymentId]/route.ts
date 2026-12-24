// PATCH  /api/admin/orders/[id]/payments/[paymentId] - изменить запись журнала.
// DELETE /api/admin/orders/[id]/payments/[paymentId] - удалить запись журнала.
// Оба действия только правят админскую БД: уведомления покупателю не уходят.
// paidAmount заказа пересчитывается из журнала.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { deletePayment, updatePayment } from "@/lib/payments";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const updateSchema = z.object({
  amount: z.number().int().refine((value) => value !== 0, "Сумма не может быть нулевой"),
  kind: z.enum(["prepayment", "manual", "final"]).optional(),
  bank: z.string().trim().max(60).optional(),
  comment: z.string().trim().max(200).optional(),
  createdAt: z.coerce.date().optional(),
});

async function orderWithPayments(id: string) {
  return db.order.findUnique({ where: { id }, include: { items: true, payments: true } });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; paymentId: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id, paymentId } = await params;
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Неверные данные платежа" },
      { status: 400 },
    );
  }
  const data = parsed.data;
  const updated = await updatePayment({
    orderId: id,
    paymentId,
    amount: data.amount,
    kind: data.kind,
    bank: data.bank,
    comment: data.comment,
    createdAt: data.createdAt,
  });
  if (!updated) {
    return NextResponse.json({ error: "Платёж не найден" }, { status: 404 });
  }
  return NextResponse.json(
    { order: await orderWithPayments(id) },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; paymentId: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id, paymentId } = await params;
  const removed = await deletePayment({ orderId: id, paymentId });
  if (!removed) {
    return NextResponse.json({ error: "Платёж не найден" }, { status: 404 });
  }
  return NextResponse.json(
    { order: await orderWithPayments(id) },
    { headers: { "cache-control": "no-store" } },
  );
}
