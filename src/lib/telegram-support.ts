// Формирование сообщений поддержки для Telegram-зеркала: чистые функции
// без БД и без обращений к сети. Импортируется standalone-ботом, поэтому
// импорты внутри src/lib только относительные.

import { orderStatusLabel } from "./order-status";
import { formatRub } from "./telegram";

const TOPIC_NAME_LIMIT = 128;
const MESSAGE_LIMIT = 4000;

export interface SupportTopicNameInput {
  displayName?: string | null;
  orderNumber?: string | null;
  id: string;
}

function cleanLine(value: string | null | undefined): string {
  return (value ?? "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Название темы в форуме: «КМ-123456 · Анна» или «Анна #abc123», не длиннее 128. */
export function supportTopicName({ displayName, orderNumber, id }: SupportTopicNameInput): string {
  const name = cleanLine(displayName) || "Гость";
  const order = cleanLine(orderNumber);
  const raw = order ? `${order} · ${name}` : `${name} #${cleanLine(id)}`;
  return raw.length > TOPIC_NAME_LIMIT ? `${raw.slice(0, TOPIC_NAME_LIMIT - 1)}…` : raw;
}

function isPublicHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return host !== "localhost" && host !== "127.0.0.1" && !host.endsWith(".localhost");
  } catch {
    return false;
  }
}

/** Ссылка на админку для кнопки; localhost/невалидный/не https → null. */
export function supportAdminUrl(conversationId: string): string | null {
  const raw = (
    process.env.PUBLIC_SITE_URL?.trim() || process.env.BETTER_AUTH_URL?.trim() || ""
  ).replace(/\/+$/, "");
  if (!raw || !isPublicHttpsUrl(raw)) return null;
  return `${raw}/?admin=1#support-${encodeURIComponent(conversationId)}`;
}

export interface SupportMirrorConversation {
  id: string;
}

export interface SupportMirrorMessage {
  author: "customer" | "admin";
  body: string;
  source?: string | null;
}

export interface SupportMirrorOrder {
  number: string;
  status: string;
  total: number;
}

export interface SupportMirrorPayloadInput {
  conversation: SupportMirrorConversation;
  message: SupportMirrorMessage;
  order: SupportMirrorOrder | null;
  first: boolean;
  adminUrl: string | null;
}

export interface SupportMirrorPayload {
  text: string;
  button?: { text: string; url: string };
}

function clampMessage(text: string): string {
  return text.length > MESSAGE_LIMIT ? `${text.slice(0, MESSAGE_LIMIT - 1)}…` : text;
}

/**
 * Текст сообщения для темы форума и кнопка админки. В Telegram уходят только
 * номер/статус/сумма заказа и текст — контакты, адрес и состав не попадают.
 * Сообщения из самого Telegram не зеркалируются обратно (null).
 */
export function buildSupportMirrorPayload({
  message,
  order,
  first,
  adminUrl,
}: SupportMirrorPayloadInput): SupportMirrorPayload | null {
  if (message.source === "telegram") return null;

  const prefix = message.author === "admin" ? "Оператор: " : "Покупатель: ";
  const body = `${prefix}${message.body}`;
  const header =
    first && order
      ? [
          `Заказ ${order.number}`,
          `Статус: ${orderStatusLabel(order.status)}`,
          `Сумма: ${formatRub(order.total)}`,
        ].join("\n")
      : "";
  const text = clampMessage(header ? `${header}\n\n${body}` : body);

  const button =
    message.author === "customer" && adminUrl && isPublicHttpsUrl(adminUrl)
      ? { text: "Открыть в поддержке", url: adminUrl }
      : undefined;
  return button ? { text, button } : { text };
}
