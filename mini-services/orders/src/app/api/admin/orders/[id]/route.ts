// GET   /api/admin/orders/[id] - заказ с позициями и оплатами для карточки.
// PATCH /api/admin/orders/[id] - изменения заказа из карточки: статус,
// трек-номер, стоимость доставки и отметка её оплаты.
// После смены статуса best-effort уведомляем сайт: Telegram-уведомление
// покупателю отправляет сайт (там живут User и привязка чатов). Сбой сайта
// не ломает ответ.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { isAdminRequest, requireAdmin } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { ORDER_STATUSES } from "@/lib/order-status";
import { notifySiteOrderStatus, notifySitePayment, orderNotifyContext } from "@/lib/site-client";
import { refineTermFromDelivered } from "@/lib/delivery-terms";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const orderInclude = {
  items: true,
  payments: { orderBy: { sequence: "asc" as const } },
} satisfies Prisma.OrderInclude;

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
  const order = await db.order.findUnique({ where: { id }, include: orderInclude });
  if (!order) {
    return NextResponse.json({ error: "Заказ не найден" }, { status: 404 });
  }
  return NextResponse.json({ order }, { headers: { "cache-control": "no-store" } });
}

const patchSchema = z
  .object({
    status: z.enum(ORDER_STATUSES).optional(),
    // Отправлять ли уведомление покупателю (чекбокс в админке, по умолчанию да)
    notifyTelegram: z.boolean().default(true),
    trackNumber: z.string().trim().max(100).optional(),
    // Стоимость доставки, выставленная менеджером, ₽
    deliveryCost: z.number().int().min(0).max(10_000_000).optional(),
    // Отметить доставку оплаченной
    deliveryPaid: z.boolean().optional(),
    // Ручная правка даты получения (статус «Доставлено»): YYYY-MM-DD или ISO
    deliveredAt: z.string().trim().min(4).max(40).optional(),
  })
  .refine(
    (value) =>
      value.status !== undefined ||
      value.trackNumber !== undefined ||
      value.deliveryCost !== undefined ||
      value.deliveryPaid !== undefined ||
      value.deliveredAt !== undefined,
    "Нет изменений заказа",
  );

// Дата из input[type=date] (YYYY-MM-DD) — полдень локального дня, чтобы
// календарная дата не съехала между поясами; полная ISO-строка — как есть.
function parseDeliveredAt(value: string): Date | null {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Неверные данные заказа" },
      { status: 400 },
    );
  }
  const data = parsed.data;

  const order = await db.order.findUnique({ where: { id }, include: orderInclude });
  if (!order) {
    return NextResponse.json({ error: "Заказ не найден" }, { status: 404 });
  }

  // Ручная правка даты получения: только у доставленного заказа и в разумных
  // пределах — не раньше создания и не в будущем (статус ставится вручную)
  let parsedDeliveredAt: Date | undefined;
  if (data.deliveredAt !== undefined) {
    if (order.status !== "delivered") {
      return NextResponse.json(
        { error: "Дату доставки можно изменить только у доставленного заказа" },
        { status: 400 },
      );
    }
    const candidate = parseDeliveredAt(data.deliveredAt);
    if (!candidate) {
      return NextResponse.json({ error: "Некорректная дата доставки" }, { status: 400 });
    }
    parsedDeliveredAt = candidate;
    if (parsedDeliveredAt.getTime() > Date.now()) {
      return NextResponse.json(
        { error: "Дата доставки не может быть в будущем" },
        { status: 400 },
      );
    }
    if (parsedDeliveredAt.getTime() < startOfDay(order.createdAt)) {
      return NextResponse.json(
        { error: "Дата доставки не может быть раньше даты заказа" },
        { status: 400 },
      );
    }
  }

  const update: Prisma.OrderUpdateInput = {};
  if (data.status !== undefined) {
    update.status = data.status;
    // Дата отмены: фиксируем при переходе в cancelled, сбрасываем при возврате
    if (data.status === "cancelled" && order.status !== "cancelled") update.cancelledAt = new Date();
    if (data.status !== "cancelled") update.cancelledAt = null;
    // Дата получения: фиксируем при переходе в delivered, сбрасываем при выходе
    if (data.status === "delivered" && order.status !== "delivered") update.deliveredAt = new Date();
    if (data.status !== "delivered") update.deliveredAt = null;
  }
  if (data.trackNumber !== undefined) update.trackNumber = data.trackNumber;
  if (data.deliveryCost !== undefined) {
    update.deliveryCost = data.deliveryCost;
    // Оплачено не больше стоимости: при уменьшении суммы оплата подрезается
    update.deliveryPaidAmount = Math.min(order.deliveryPaidAmount, data.deliveryCost);
  }
  if (data.deliveryPaid) {
    const cost = data.deliveryCost ?? order.deliveryCost;
    if (cost > 0) update.deliveryPaidAmount = cost;
  }
  if (parsedDeliveredAt) update.deliveredAt = parsedDeliveredAt;

  const updated = await db.order.update({
    where: { id },
    data: update,
    include: orderInclude,
  });

  // Уточнение справочника сроков по доставленному заказу: сбой не ломает ответ.
  // Правка даты получения уточняет заново (приближение: среднее считается от
  // прежнего значения, историю вкладов отдельного заказа справочник не хранит).
  const deliveredAtChanged =
    parsedDeliveredAt !== undefined &&
    order.deliveredAt?.getTime() !== updated.deliveredAt?.getTime();
  if (
    (data.status === "delivered" && order.status !== "delivered") ||
    (deliveredAtChanged && updated.status === "delivered")
  ) {
    try {
      await refineTermFromDelivered(updated);
    } catch (error) {
      console.error("refineTermFromDelivered:", error);
    }
  }

  // Все изменения статуса и оплаты уходят покупателю: Telegram и почту
  // отправляет сайт (там живут User и привязка чатов). Сбой сайта не ломает ответ.
  if (data.notifyTelegram) {
    if (data.status !== undefined && order.status !== updated.status) {
      await notifySiteOrderStatus(orderNotifyContext(updated));
    }
    // Оплата доставки - отдельный платёж вне журнала товаров
    if (updated.deliveryPaidAmount > order.deliveryPaidAmount) {
      await notifySitePayment({
        ...orderNotifyContext(updated),
        amount: updated.deliveryPaidAmount - order.deliveryPaidAmount,
        kind: "delivery",
      });
    }
  }

  return NextResponse.json({ order: updated }, { headers: { "cache-control": "no-store" } });
}
