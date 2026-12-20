// GET   /api/admin/orders/[id] - заказ с позициями и оплатами для карточки.
// PATCH /api/admin/orders/[id] - смена статуса заказа администратором.
// После сохранения best-effort уведомляем сайт: Telegram-уведомление покупателю
// отправляет сайт (там живут User и привязка чатов). Сбой сайта не ломает ответ.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isAdminRequest, requireAdmin } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { ORDER_STATUSES } from "@/lib/order-status";
import { notifySiteOrderStatus } from "@/lib/site-client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  if (!isAdminAllowed(request)) return publicEdgeNotFound();
  if (!isAdminRequest(request)) {
    return NextResponse.json(
      { error: "Требуется авторизация администратора" },
      { status: 401 },
    );
  }
  const { id } = await params;
  const order = await db.order.findUnique({
    where: { id },
    include: {
      items: true,
      payments: { orderBy: { sequence: "asc" } },
    },
  });
  if (!order) {
    return NextResponse.json({ error: "Заказ не найден" }, { status: 404 });
  }
  return NextResponse.json({ order }, { headers: { "cache-control": "no-store" } });
}

const patchSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  // Отправлять ли уведомление покупателю (чекбокс в админке, по умолчанию да)
  notifyTelegram: z.boolean().default(true),
});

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

  const order = await db.order.findUnique({ where: { id }, include: { items: true } });
  if (!order) {
    return NextResponse.json({ error: "Заказ не найден" }, { status: 404 });
  }

  const updated =
    order.status === parsed.data.status
      ? order
      : await db.order.update({ where: { id }, data: { status: parsed.data.status } });

  if (order.status !== updated.status && parsed.data.notifyTelegram) {
    await notifySiteOrderStatus({
      userId: updated.userId,
      orderId: updated.id,
      number: updated.number,
      total: updated.total,
      status: parsed.data.status,
      email: updated.email,
      items: order.items.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        image: item.image,
        price: item.price,
      })),
    });
  }

  return NextResponse.json({ order: updated }, { headers: { "cache-control": "no-store" } });
}
