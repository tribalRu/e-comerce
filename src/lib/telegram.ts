// Telegram Bot API: отправка сообщений, тексты уведомлений и разбор команд.
//
// Мягкий сбой: если токен не задан или Telegram недоступен, функции молчат
// (возвращают false) — оформление заказа и смена статуса не должны ломаться
// из-за внешнего сервиса.
//
// Здесь нет обращений к БД: этим файлом пользуются и сайт, и бот
// (scripts/telegram-bot.ts), поэтому импорты внутри src/lib относительные.

import { orderStatusLabel } from "./order-status";

export function telegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN);
}

/** Username бота без @ и пробелов — для ссылки t.me/... в ЛК. */
export function telegramBotUsername(): string {
  return (process.env.TELEGRAM_BOT_USERNAME ?? "").trim().replace(/^@/, "");
}

export async function sendTelegramMessage(chatId: string, text: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return false;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      // 5 секунд: зависший Telegram не должен держать ответ админского запроса
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      console.error(`Telegram sendMessage: HTTP ${response.status}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error("Telegram sendMessage:", error);
    return false;
  }
}

export function formatRub(total: number): string {
  return `${new Intl.NumberFormat("ru-RU").format(total)} ₽`;
}

/** Сообщение покупателю о смене статуса его заказа. */
export function orderStatusMessage(
  order: { number: string; total: number },
  status: string,
): string {
  return `Заказ ${order.number}: ${orderStatusLabel(status)}\nСумма: ${formatRub(order.total)}`;
}

/** Сообщение администратору о новом заказе. */
export function adminNewOrderMessage(order: {
  number: string;
  total: number;
  customerName: string;
  phone: string;
  delivery: string;
  itemsCount: number;
}): string {
  return [
    `🆕 Новый заказ ${order.number}`,
    `Покупатель: ${order.customerName}, ${order.phone}`,
    `Доставка: ${order.delivery === "pickup" ? "самовывоз" : "доставка"}`,
    `Позиций: ${order.itemsCount}`,
    `Сумма: ${formatRub(order.total)}`,
  ].join("\n");
}

export type TelegramCommand =
  | { command: "start"; token?: string }
  | { command: "stop" }
  | { command: "unknown" };

/** Разбор текста сообщения боту: /start [token], /stop (суффикс @botname снимается). */
export function parseTelegramCommand(text: string): TelegramCommand {
  const [raw, ...rest] = text.trim().split(/\s+/);
  const name = (raw ?? "").split("@")[0]?.toLowerCase();
  if (name === "/start") {
    return rest[0] ? { command: "start", token: rest[0] } : { command: "start" };
  }
  if (name === "/stop") return { command: "stop" };
  return { command: "unknown" };
}
