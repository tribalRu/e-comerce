// POST /api/admin/orders/[id]/payments - записать оплату по заказу вручную.
// Тело: { amount, kind?, comment?, createdAt? }; отрицательная сумма - сторно
// ошибки. createdAt - дата совершения платежа для исторических данных
// (по умолчанию текущее время). paidAmount пересчитывается из журнала.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { recordPayment } from "@/lib/payments";
import { notifySitePayment, orderNotifyContext } from "@/lib/site-client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const paymentSchema = z.object({
  amount: z.number().int().refine((value) => value !== 0, "Сумма не может быть нулевой"),
  kind: z.enum(["prepayment", "manual", "final"]).default("manual"),
  // Название банка из настраиваемого справочника (пусто - не указан)
  bank: z.string().trim().max(60).default(""),
  comment: z.string().trim().max(200).default(""),
  // Дата платежа из формы (ISO): исторические данные вместо now
  createdAt: z.coerce.date().optional(),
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
    return NextResponse.json({ error: "Неверные данные платежа" }, { status: 400 });
  }

  const result = await recordPayment({ orderId: id, ...parsed.data });
  if (!result) {
    return NextResponse.json({ error: "Заказ не найден" }, { status: 404 });
  }

  const order = await db.order.findUnique({ where: { id }, include: { items: true, payments: true } });
  if (order) {
    // Best-effort: покупатель узнает об оплате в Telegram/почте, письмо
    // выбирается по типу платежа (предоплата/доплата/ручная сумма)
    await notifySitePayment({
      ...orderNotifyContext(order),
      amount: parsed.data.amount,
      kind: parsed.data.kind,
      paymentDate: parsed.data.createdAt?.toISOString(),
    });
  }
  return NextResponse.json({ order }, { headers: { "cache-control": "no-store" } });
}
