// Уведомления о заказах в Telegram: кто получает сообщения и при каких событиях.
// Отправка мягкая (см. telegram.ts) и никогда не ломает заказ.
//
// Здесь есть обращения к БД, поэтому этим файлом пользуется только сайт;
// бот (scripts/telegram-bot.ts) импортирует чистый telegram.ts.

import { db } from "@/lib/db";
import { adminNewOrderMessage, orderStatusMessage, sendTelegramMessage } from "@/lib/telegram";
import type { OrderStatus } from "@/lib/order-status";

/** Покупатель: сообщение только если Telegram привязан и уведомления включены. */
export async function notifyCustomerOrderStatus(
  order: { userId: string | null; number: string; total: number },
  status: OrderStatus,
): Promise<boolean> {
  // Мягкий сбой: статус уже сохранён, ошибка БД/сети не должна превращаться в 500
  try {
    if (!order.userId) return false;
    const user = await db.user.findUnique({
      where: { id: order.userId },
      select: { telegramChatId: true, telegramNotifications: true },
    });
    if (!user?.telegramChatId || !user.telegramNotifications) return false;
    return sendTelegramMessage(user.telegramChatId, orderStatusMessage(order, status));
  } catch (error) {
    console.error("Telegram notify customer:", error);
    return false;
  }
}

/** Администратор: чат из TELEGRAM_ADMIN_CHAT_ID (не задан — молчим). */
export async function notifyAdminNewOrder(order: {
  number: string;
  total: number;
  customerName: string;
  phone: string;
  delivery: string;
  itemsCount: number;
}): Promise<boolean> {
  const chatId = process.env.TELEGRAM_ADMIN_CHAT_ID;
  if (!chatId) return false;
  return sendTelegramMessage(chatId, adminNewOrderMessage(order));
}
