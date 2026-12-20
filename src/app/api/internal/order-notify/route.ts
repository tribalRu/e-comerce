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
import { orderEmail, sendEmail, senderAddress } from "@/lib/email";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const notifySchema = z.object({
  userId: z.string().max(64).nullable().optional(),
  number: z.string().min(1).max(50),
  // id заказа в orders: ссылка на конкретный заказ в письме
  orderId: z.string().max(64).optional(),
  total: z.number().int().min(0),
  status: z.string().max(30),
  // Почта покупателя из заказа: письмо о статусе (если указана)
  email: z.string().max(200).nullable().optional(),
  // Контекст заказа для шаблона письма: имя, адрес, оплата, даты, суммы
  customerName: z.string().max(200).optional(),
  address: z.string().max(500).nullable().optional(),
  delivery: z.string().max(20).optional(),
  payment: z.string().max(20).optional(),
  prepaymentExpected: z.number().int().min(0).optional(),
  paidAmount: z.number().int().min(0).optional(),
  createdAt: z.string().max(40).optional(),
  // Дата отмены заказа (ISO): в письме об отмене
  cancelledAt: z.string().max(40).nullable().optional(),
  items: z
    .array(
      z.object({
        name: z.string().max(300),
        // Название в написании источника (EN) - строка под названием в письме
        nameOriginal: z.string().max(300).optional(),
        quantity: z.number().int().positive(),
        image: z.string().max(500).default(""),
        // Цена за единицу: нужна для сводки в письме (может отсутствовать)
        price: z.number().int().min(0).optional(),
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
  const status = isOrderStatus(data.status) ? data.status : null;
  const notified = status
    ? await notifyCustomerOrderStatus(
        {
          userId: data.userId ?? null,
          number: data.number,
          total: data.total,
          items: data.items,
        },
        status,
      )
    : false;

  // Письмо о статусе на почту покупателя (best-effort, как и Telegram)
  const emailed =
    status && data.email
      ? await sendEmail({
          to: data.email,
          from: senderAddress("orders"),
          ...orderEmail({
            name: data.customerName,
            order: {
              id: data.orderId,
              number: data.number,
              total: data.total,
              status,
              delivery: data.delivery,
              address: data.address,
              payment: data.payment,
              prepaymentExpected: data.prepaymentExpected,
              paidAmount: data.paidAmount,
              createdAt: data.createdAt,
              cancelledAt: data.cancelledAt,
            },
            items: data.items,
          }),
        })
      : false;

  return NextResponse.json(
    { ok: true, notified, emailed },
    { headers: { "cache-control": "no-store" } },
  );
}
