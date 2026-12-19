// POST /api/internal/payment-notify - уведомление покупателя об учтённой оплате.
//
// Вызывает сервис orders, когда администратор записал платёж по заказу.
// Telegram и почта живут на сайте. Ответ всегда 200 при верной подписи:
// уведомление мягкое и не должно ломать учёт платежа.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { formatRub, sendTelegramMessage } from "@/lib/telegram";
import { sendEmail } from "@/lib/email";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const notifySchema = z.object({
  userId: z.string().max(64).nullable().optional(),
  email: z.string().max(200).nullable().optional(),
  orderNumber: z.string().min(1).max(50),
  amount: z.number().int(),
  paid: z.number().int(),
  total: z.number().int().min(0),
});

const KIND_LABEL = (amount: number): string =>
  amount < 0 ? "Сторно оплаты" : "Оплата получена";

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
  const remaining = Math.max(0, data.total - data.paid);

  const text = [
    `${KIND_LABEL(data.amount)}: заказ ${data.orderNumber}`,
    `Сумма: ${formatRub(data.amount)}`,
    `Оплачено: ${formatRub(data.paid)} из ${formatRub(data.total)}`,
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

  const emailed = data.email
    ? await sendEmail({
        to: data.email,
        subject: `Заказ ${data.orderNumber}: ${data.amount < 0 ? "сторно" : "оплата"} ${formatRub(data.amount)}`,
        html: `<p style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-line">${text}</p>`,
      })
    : false;

  return NextResponse.json(
    { ok: true, notified, emailed },
    { headers: { "cache-control": "no-store" } },
  );
}
