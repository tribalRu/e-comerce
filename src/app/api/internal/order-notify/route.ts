// POST /api/internal/order-notify - уведомление покупателя о смене статуса.
//
// Вызывает сервис orders (HMAC), когда администратор меняет статус заказа.
// Telegram живёт на сайте: там User и привязка чатов. Ответ всегда 200 при
// верной подписи: уведомление мягкое, его сбой не должен ломать смену статуса
// в orders.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { isOrderStatus } from "@/lib/order-status";
import { notifyCustomerOrderStatus } from "@/lib/telegram-notify";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const notifySchema = z.object({
  userId: z.string().max(64).nullable().optional(),
  number: z.string().min(1).max(50),
  total: z.number().int().min(0),
  status: z.string().max(30),
  items: z
    .array(
      z.object({
        name: z.string().max(300),
        quantity: z.number().int().positive(),
        image: z.string().max(500).default(""),
      }),
    )
    .max(100)
    .default([]),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  const raw = await readInternalBody(request);
  if (!raw.ok) return raw.response;

  let json: unknown;
  try {
    json = JSON.parse(raw.body);
  } catch {
    return internalError(400, "INVALID_JSON", "Некорректный JSON");
  }
  const parsed = notifySchema.safeParse(json);
  if (!parsed.success) {
    return internalError(400, "INVALID_BODY", "Неверное тело уведомления");
  }
  const data = parsed.data;

  // Неизвестный (легаси) статус не уведомляем, но и не считаем ошибкой
  const notified = isOrderStatus(data.status)
    ? await notifyCustomerOrderStatus(
        {
          userId: data.userId ?? null,
          number: data.number,
          total: data.total,
          items: data.items,
        },
        data.status,
      )
    : false;

  return NextResponse.json({ ok: true, notified }, { headers: { "cache-control": "no-store" } });
}
