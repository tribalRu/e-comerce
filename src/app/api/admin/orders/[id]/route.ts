// PATCH /api/admin/orders/[id] - смена статуса заказа администратором.
// Уведомление покупателю в Telegram уходит только при реальной смене статуса
// и никогда не ломает ответ (soft-fail, см. telegram-notify.ts).

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { ORDER_STATUSES } from "@/lib/order-status";
import { notifyCustomerOrderStatus } from "@/lib/telegram-notify";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const patchSchema = z.object({ status: z.enum(ORDER_STATUSES) });

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Неизвестный статус заказа" }, { status: 400 });
  }

  const order = await db.order.findUnique({
    where: { id },
    include: { items: { select: { name: true, quantity: true, image: true } } },
  });
  if (!order) {
    return NextResponse.json({ error: "Заказ не найден" }, { status: 404 });
  }

  const updated =
    order.status === parsed.data.status
      ? order
      : await db.order.update({ where: { id }, data: { status: parsed.data.status } });

  if (order.status !== updated.status) {
    await notifyCustomerOrderStatus(
      {
        userId: updated.userId,
        number: updated.number,
        total: updated.total,
        items: order.items,
      },
      parsed.data.status,
    );
  }

  return NextResponse.json({ order: updated }, { headers: { "cache-control": "no-store" } });
}
