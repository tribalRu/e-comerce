// Формирование сообщений поддержки для Telegram-зеркала и приём ответов
// оператора. Импортируется standalone-ботом, поэтому импорты внутри src/lib
// только относительные.

import { orderStatusLabel } from "./order-status";
import { loadSupportOrder } from "./support/orders";
import {
  addTelegramAdminMessage,
  loadSupportMirrorSource,
  setSupportConversationTelegramTopic,
} from "./support/store";
import { createTelegramForumTopic, formatRub, sendTelegramMessage } from "./telegram";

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

function supportChatId(): string {
  return process.env.TELEGRAM_SUPPORT_CHAT_ID?.trim() ?? "";
}

// Зеркало best-effort: один диалог — одна очередь, чтобы два быстрых
// сообщения не создали две темы.
const pendingMirrors = new Map<string, Promise<unknown>>();

async function mirrorNow(conversationId: string, messageId: string): Promise<boolean> {
  const chatId = supportChatId();
  if (!chatId) return false;

  const source = await loadSupportMirrorSource(conversationId, messageId);
  if (!source || source.message.source !== "site") return false;

  const { conversation, message } = source;
  let threadChatId = conversation.telegramChatId;
  let threadId = conversation.telegramThreadId;
  if (!threadChatId || threadId === null) {
    const topic = await createTelegramForumTopic(
      chatId,
      supportTopicName({
        displayName: conversation.displayName,
        orderNumber: conversation.orderNumber,
        id: conversation.id,
      }),
    );
    if (!topic) return false;
    threadChatId = chatId;
    threadId = topic.threadId;
    await setSupportConversationTelegramTopic(conversation.id, threadChatId, threadId);
  }

  let order: SupportMirrorOrder | null = null;
  if (conversation.userId && conversation.orderId) {
    try {
      const loaded = await loadSupportOrder(conversation.userId, conversation.orderId);
      if (loaded.state === "ok") {
        order = {
          number: loaded.order.number,
          status: loaded.order.status,
          total: loaded.order.total,
        };
      }
    } catch (error) {
      console.error("Telegram support mirror: order load failed:", error);
    }
  }

  const payload = buildSupportMirrorPayload({
    conversation: { id: conversation.id },
    message: {
      author: message.author,
      body: message.body,
      source: message.source,
    },
    order,
    first: source.first,
    adminUrl: supportAdminUrl(conversation.id),
  });
  if (!payload) return false;
  return sendTelegramMessage(
    threadChatId,
    payload.text,
    payload.button ? { threadId, button: payload.button } : { threadId },
  );
}

/** Скопировать сообщение сайта в тему форума; ошибки только в лог, → false. */
export async function mirrorSupportMessage(
  conversationId: string,
  messageId: string,
): Promise<boolean> {
  if (!supportChatId()) return false;
  const previous = pendingMirrors.get(conversationId) ?? Promise.resolve();
  const current = previous
    .catch(() => undefined)
    .then(() => mirrorNow(conversationId, messageId))
    .catch((error) => {
      console.error("Telegram support mirror:", error);
      return false;
    });
  pendingMirrors.set(conversationId, current);
  try {
    return await current;
  } finally {
    if (pendingMirrors.get(conversationId) === current) {
      pendingMirrors.delete(conversationId);
    }
  }
}

export interface TelegramAdminMessageInput {
  chatId: string;
  threadId?: number | null;
  messageId: number;
  text?: string | null;
  username?: string | null;
}

export type TelegramAdminMessageResult =
  | "added"
  | "duplicate"
  | "unknown"
  | "closed"
  | "ignored";

/** Ответ оператора из темы форума: валидация и запись в диалог по теме. */
export async function receiveTelegramAdminMessage(
  input: TelegramAdminMessageInput,
): Promise<TelegramAdminMessageResult> {
  const chatId = supportChatId();
  if (!chatId || input.chatId !== chatId) return "ignored";
  if (input.threadId === undefined || input.threadId === null) return "ignored";
  const body = (input.text ?? "").trim();
  if (body.length < 1 || body.length > MESSAGE_LIMIT) return "ignored";
  const username = (input.username ?? "").trim().replace(/^@/, "");
  const adminLabel = username ? `@${username}` : "Оператор";
  return addTelegramAdminMessage({
    chatId,
    threadId: input.threadId,
    telegramMessageId: input.messageId,
    body,
    adminLabel,
  });
}
