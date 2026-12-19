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
// Таймаут по умолчанию 5 с: зависший Telegram не должен держать ответ.
async function telegramRequest(
  method: string,
  body: BodyInit,
  options: { headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return false;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: options.headers,
      body,
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    });
    // Тело читаем всегда: даже при HTTP 400 Telegram присылает точную причину
    // (chat not found, wrong file identifier и т.п.) в description
    const data = (await response.json().catch(() => null)) as
      | { ok?: boolean; description?: string }
      | null;
    if (!response.ok || !data?.ok) {
      console.error(`Telegram ${method}: ${data?.description ?? `HTTP ${response.status}`}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error(`Telegram ${method}:`, error);
    return false;
  }
}

function telegramApi(method: string, payload: Record<string, unknown>): Promise<boolean> {
  return telegramRequest(method, JSON.stringify(payload), {
    headers: { "content-type": "application/json" },
  });
}

// Подпись к фото в Telegram ограничена 1024 символами
function captionText(text: string): string {
  return text.length > 1000 ? `${text.slice(0, 1000)}…` : text;
}

export async function sendTelegramMessage(chatId: string, text: string): Promise<boolean> {
  return telegramApi("sendMessage", { chat_id: chatId, text, disable_web_page_preview: true });
}

/** Фото файлом (multipart): коллаж собирается на сервере, хостинг картинки не нужен. */
export async function sendTelegramPhoto(
  chatId: string,
  photo: Uint8Array,
  caption: string,
): Promise<boolean> {
  const form = new FormData();
  form.set("chat_id", chatId);
  form.set("caption", captionText(caption));
  form.set("photo", new Blob([photo as unknown as BlobPart], { type: "image/jpeg" }), "order.jpg");
  // Загрузка фото дольше текста: 10 с вместо 5
  return telegramRequest("sendPhoto", form, { timeoutMs: 10_000 });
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
    if (await telegramApi("sendPhoto", { chat_id: chatId, photo: photoUrl, caption: captionText(text) })) {
      return true;
    }
  }
  return telegramApi("sendMessage", { chat_id: chatId, text, disable_web_page_preview: true });
}

/** URL картинки, который может скачать сервер сайта (коллаж): localhost тоже годится. */
export function serverImageUrl(image: string): string | null {
  const value = image.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (!value.startsWith("/")) return null;
  const base = (process.env.BETTER_AUTH_URL ?? "").replace(/\/+$/, "");
  return base ? `${base}${value}` : null;
}

/** Публичный URL картинки для Telegram: абсолютный https, локальный — от сайта. */
export function publicImageUrl(image: string): string | null {
  const url = serverImageUrl(image);
  if (!url || !/^https:\/\//i.test(url)) return null;
  try {
    const host = new URL(url).hostname;
    // Telegram скачивает фото со своих серверов: localhost ему недоступен
    if (host === "localhost" || host === "127.0.0.1") return null;
    return url;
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
  order: { number: string; total: number; items: TelegramOrderItem[]; prepaymentExpected?: number },
  status: string,
): string {
  const prepayment = order.prepaymentExpected ?? 0;
  return [
    `Заказ ${order.number}: ${orderStatusLabel(status)}`,
    `Сумма: ${formatRub(order.total)}`,
    itemsLines(order.items),
    prepayment > 0
      ? `К оплате: ${formatRub(prepayment)}\nОстальное - по факту поступления в продажу (придёт оповещение).`
      : "",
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
