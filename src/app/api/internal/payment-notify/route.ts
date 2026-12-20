// POST /api/internal/payment-notify - уведомление покупателя об учтённой оплате.
//
// Вызывает сервис orders, когда администратор записал платёж по заказу:
// предоплата, доплата, ручная сумма, сторно или оплата доставки.
// Telegram и почта живут на сайте. Ответ всегда 200 при верной подписи:
// уведомление мягкое и не должно ломать учёт платежа.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { formatRub, sendTelegramMessage } from "@/lib/telegram";
import { paymentEmail, sendEmail, senderAddress } from "@/lib/email";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const notifySchema = z.object({
  userId: z.string().max(64).nullable().optional(),
  email: z.string().max(200).nullable().optional(),
  orderNumber: z.string().min(1).max(50),
  // id заказа в orders: ссылка на конкретный заказ в письме
  orderId: z.string().max(64).optional(),
  amount: z.number().int(),
  // Учтено оплат по журналу после этого платежа
  paidAmount: z.number().int().min(0).optional(),
  total: z.number().int().min(0),
  // Тип платежа: prepayment | final | manual | delivery
  kind: z.string().max(20).default("manual"),
  // Дата совершения платежа (ручной ввод исторических данных)
  paymentDate: z.string().max(40).optional(),
  // Контекст заказа для шаблона письма
  customerName: z.string().max(200).optional(),
  address: z.string().max(500).nullable().optional(),
  delivery: z.string().max(20).optional(),
  payment: z.string().max(20).optional(),
  prepaymentExpected: z.number().int().min(0).optional(),
  createdAt: z.string().max(40).optional(),
  items: z
    .array(
      z.object({
        name: z.string().max(300),
        nameOriginal: z.string().max(300).optional(),
        quantity: z.number().int().positive(),
        image: z.string().max(500).default(""),
        price: z.number().int().min(0).optional(),
      }),
    )
    .max(100)
    .default([]),
});

const KIND_LABEL = (amount: number, kind: string): string =>
  amount < 0 ? "Сторно оплаты" : kind === "delivery" ? "Оплата доставки" : "Оплата получена";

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
  const paid = data.paidAmount ?? Math.max(0, data.amount);
  const remaining = Math.max(0, data.total - paid);

  const text = [
    `${KIND_LABEL(data.amount, data.kind)}: заказ ${data.orderNumber}`,
    `Сумма: ${formatRub(data.amount)}`,
    `Оплачено: ${formatRub(paid)} из ${formatRub(data.total)}`,
    remaining > 0 ? `Остаток к оплате: ${formatRub(remaining)}` : "Заказ оплачен полностью.",
  ].join("\n");

  let notified = false;
  if (data.userId) {
    const user = await db.user.findUnique({
      where: { id: data.userId },
      select: { telegramChatId: true, telegramNotifications: true },
    });
    if (user?.telegramChatId && user.telegramNotifications) {
      notified = await sendTelegramMessage(user.telegramChatId, text);
    }
  }

  // Письмо: по шаблону дизайна для оплат; сторно и оплата доставки - простой текст
  const templateEmail =
    data.amount > 0 && data.kind !== "delivery"
      ? paymentEmail(
          {
            name: data.customerName,
            order: {
              id: data.orderId,
              number: data.orderNumber,
              total: data.total,
              status: data.kind === "prepayment" ? "prepayment" : "paid",
              delivery: data.delivery,
              address: data.address,
              payment: data.payment,
              prepaymentExpected: data.prepaymentExpected,
              paidAmount: paid,
              createdAt: data.createdAt,
            },
            items: data.items,
          },
          { amount: data.amount, kind: data.kind, date: data.paymentDate },
        )
      : null;
  const emailed = data.email
    ? await sendEmail({
        to: data.email,
        from: senderAddress("payments"),
        ...(templateEmail ?? {
          subject: `Заказ ${data.orderNumber}: ${data.amount < 0 ? "сторно" : "оплата"} ${formatRub(data.amount)}`,
          html: `<p style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-line">${text}</p>`,
          text,
        }),
      })
    : false;

  return NextResponse.json(
    { ok: true, notified, emailed },
    { headers: { "cache-control": "no-store" } },
  );
}
