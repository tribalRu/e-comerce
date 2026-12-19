// Уведомления о заказах в Telegram: кто получает сообщения и при каких событиях.
// Отправка мягкая (см. telegram.ts) и никогда не ломает заказ.
//
// Здесь есть обращения к БД, поэтому этим файлом пользуется только сайт;
// бот (scripts/telegram-bot.ts) импортирует чистый telegram.ts.

import { db } from "@/lib/db";
import {
  adminNewOrderMessage,
  orderStatusMessage,
  publicImageUrl,
  sendTelegramNotice,
  sendTelegramPhoto,
  serverImageUrl,
  type TelegramOrderItem,
} from "@/lib/telegram";
import { collageFromImages } from "@/lib/telegram-collage";
import type { OrderStatus } from "@/lib/order-status";

// Первая позиция с публичной картинкой: запасной вариант, если коллаж не собрался.
// В dev (localhost) публичного URL нет - уйдёт обычный текст.
function firstImage(items: TelegramOrderItem[]): string | null {
  for (const item of items) {
    const url = publicImageUrl(item.image);
    if (url) return url;
  }
  return null;
}

// Одно уведомление: коллаж миниатюр файлом, иначе фото по URL, иначе текст.
// Ни один вариант не бросает - картинка не критична, текст уходит всегда.
async function sendOrderNotice(
  chatId: string,
  text: string,
  items: TelegramOrderItem[],
): Promise<boolean> {
  const urls = items
    .map((item) => serverImageUrl(item.image))
    .filter((url): url is string => url !== null);
  if (urls.length > 0) {
    const collage = await collageFromImages(urls);
    if (collage && (await sendTelegramPhoto(chatId, collage, text))) return true;
  }
  return sendTelegramNotice(chatId, text, firstImage(items));
}

/** Покупатель: сообщение только если Telegram привязан и уведомления включены. */
export async function notifyCustomerOrderStatus(
  order: {
    userId: string | null;
    number: string;
    total: number;
    items: TelegramOrderItem[];
    prepaymentExpected?: number;
  },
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
    return sendOrderNotice(
      user.telegramChatId,
      orderStatusMessage(order, status),
      order.items,
    );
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
  items: TelegramOrderItem[];
}): Promise<boolean> {
  const chatId = process.env.TELEGRAM_ADMIN_CHAT_ID;
  if (!chatId) return false;
  return sendOrderNotice(chatId, adminNewOrderMessage(order), order.items);
}
