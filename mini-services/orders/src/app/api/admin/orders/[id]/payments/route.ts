// POST /api/admin/orders/[id]/payments - записать оплату по заказу вручную.
// Тело: { amount, kind?, comment? }; отрицательная сумма - сторно ошибки.
// paidAmount заказа пересчитывается из журнала в той же транзакции.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { recordPayment } from "@/lib/payments";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const paymentSchema = z.object({
  amount: z.number().int().refine((value) => value !== 0, "Сумма не может быть нулевой"),
  kind: z.enum(["prepayment", "manual", "final"]).default("manual"),
  comment: z.string().trim().max(200).default(""),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id } = await params;
  const parsed = paymentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Укажите сумму платежа" }, { status: 400 });
  }

  const result = await recordPayment({ orderId: id, ...parsed.data });
  if (!result) {
    return NextResponse.json({ error: "Заказ не найден" }, { status: 404 });
  }

  const order = await db.order.findUnique({ where: { id }, include: { items: true, payments: true } });
  return NextResponse.json({ order }, { headers: { "cache-control": "no-store" } });
}
