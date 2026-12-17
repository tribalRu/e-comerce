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

// Один вызов Bot API: без токена молчим, ошибки сети/API только в лог.
// Таймаут 5 с: зависший Telegram не должен держать ответ админского запроса.
async function telegramApi(method: string, payload: Record<string, unknown>): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return false;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      console.error(`Telegram ${method}: HTTP ${response.status}`);
      return false;
    }
    const data = (await response.json().catch(() => null)) as
      | { ok?: boolean; description?: string }
      | null;
    if (!data?.ok) {
      console.error(`Telegram ${method}: ${data?.description ?? "ответ не ok"}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error(`Telegram ${method}:`, error);
    return false;
  }
}

export async function sendTelegramMessage(chatId: string, text: string): Promise<boolean> {
  return telegramApi("sendMessage", { chat_id: chatId, text, disable_web_page_preview: true });
}

/**
 * Уведомление с миниатюрой: фото с подписью, а при сбое фото (или его
 * отсутствии) — обычный текст. Картинка не критична, текст уходит всегда.
 */
export async function sendTelegramNotice(
  chatId: string,
  text: string,
  photoUrl: string | null,
): Promise<boolean> {
  if (photoUrl) {
    // Подпись к фото в Telegram ограничена 1024 символами
    const caption = text.length > 1000 ? `${text.slice(0, 1000)}…` : text;
    if (await telegramApi("sendPhoto", { chat_id: chatId, photo: photoUrl, caption })) {
      return true;
    }
  }
  return telegramApi("sendMessage", { chat_id: chatId, text, disable_web_page_preview: true });
}

/** Публичный URL картинки для Telegram: абсолютный как есть, локальный — от сайта. */
export function publicImageUrl(image: string): string | null {
  const value = image.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (!value.startsWith("/")) return null;
  // Telegram скачивает фото со своих серверов: localhost ему недоступен
  const base = (process.env.BETTER_AUTH_URL ?? "").replace(/\/+$/, "");
  if (!/^https:\/\//i.test(base)) return null;
  try {
    const host = new URL(base).hostname;
    if (host === "localhost" || host === "127.0.0.1") return null;
    return `${base}${value}`;
  } catch {
    return null;
  }
}

export function formatRub(total: number): string {
  return `${new Intl.NumberFormat("ru-RU").format(total)} ₽`;
}

/** Позиция заказа для уведомлений. */
export interface TelegramOrderItem {
  name: string;
  quantity: number;
  image: string;
}

/** Строки позиций «название ×количество» для текста уведомления. */
function itemsLines(items: TelegramOrderItem[]): string {
  return items.map((item) => `• ${item.name} ×${item.quantity}`).join("\n");
}

/** Сообщение покупателю о смене статуса его заказа. */
export function orderStatusMessage(
  order: { number: string; total: number; items: TelegramOrderItem[] },
  status: string,
): string {
  return [
    `Заказ ${order.number}: ${orderStatusLabel(status)}`,
    `Сумма: ${formatRub(order.total)}`,
    itemsLines(order.items),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Сообщение администратору о новом заказе. */
export function adminNewOrderMessage(order: {
  number: string;
  total: number;
  customerName: string;
  phone: string;
  delivery: string;
  items: TelegramOrderItem[];
}): string {
  return [
    `🆕 Новый заказ ${order.number}`,
    `Покупатель: ${order.customerName}, ${order.phone}`,
    `Доставка: ${order.delivery === "pickup" ? "самовывоз" : "доставка"}`,
    `Сумма: ${formatRub(order.total)}`,
    itemsLines(order.items),
  ]
    .filter(Boolean)
    .join("\n");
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
