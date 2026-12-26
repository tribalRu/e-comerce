// Хранилище диалогов поддержки (БД сайта): доступ покупателя по токену
// гостя или userId, админские операции, приём ответов из Telegram.
// Модуль импортируется standalone-ботом — только относительные импорты.

import type {
  SupportConversation as SupportConversationRow,
  SupportMessage as SupportMessageRow,
} from "@prisma/client";
import { db } from "../db";
import { hashSupportToken, newSupportToken } from "./access";
import type { SupportViewer } from "./viewer";

export type SupportConversationStatus = "open" | "closed";

export interface SupportConversationView {
  id: string;
  status: "open" | "closed";
  orderNumber: string | null;
  createdAt: string;
  closedAt: string | null;
}

export interface SupportMessageView {
  id: string;
  author: "customer" | "admin";
  body: string;
  adminLabel: string;
  createdAt: string;
}

export interface SupportConversationDetailView extends SupportConversationView {
  userId: string | null;
  guestName: string;
  contactEmail: string;
  contactPhone: string;
  sourcePage: string;
  orderId: string | null;
  adminUnread: number;
}

export interface SupportConversationListItem extends SupportConversationDetailView {
  lastMessage: SupportMessageView | null;
}

export interface SupportConversationThread {
  conversation: SupportConversationView;
  messages: SupportMessageView[];
}

export interface SupportGuestDetails {
  guestName?: string;
  contactEmail?: string;
  contactPhone?: string;
}

export interface CreateConversationInput {
  viewer: SupportViewer;
  guest?: SupportGuestDetails;
  order?: { id: string; number: string } | null;
  body: string;
  clientId: string;
  sourcePage?: string;
}

export interface CreateConversationResult extends SupportConversationThread {
  token: string | null;
  created: boolean;
}

export type AddMessageResult =
  | { ok: true; message: SupportMessageView; created: boolean }
  | { ok: false; reason: "not_found" | "closed" };

export interface AddAdminMessageInput {
  conversationId: string;
  body: string;
  clientId: string;
  adminLabel: string;
}

export interface AddTelegramAdminMessageInput {
  chatId: string;
  threadId: number;
  telegramMessageId: number;
  body: string;
  adminLabel: string;
}

export type AddTelegramAdminMessageResult = "added" | "duplicate" | "unknown" | "closed";

const MESSAGE_ORDER = [{ createdAt: "asc" as const }, { id: "asc" as const }];

function toConversationView(row: SupportConversationRow): SupportConversationView {
  return {
    id: row.id,
    status: row.status === "closed" ? "closed" : "open",
    orderNumber: row.orderNumber,
    createdAt: row.createdAt.toISOString(),
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
  };
}

function toDetailView(row: SupportConversationRow): SupportConversationDetailView {
  return {
    ...toConversationView(row),
    userId: row.userId,
    guestName: row.guestName,
    contactEmail: row.contactEmail,
    contactPhone: row.contactPhone,
    sourcePage: row.sourcePage,
    orderId: row.orderId,
    adminUnread: row.adminUnread,
  };
}

function toMessageView(row: SupportMessageRow): SupportMessageView {
  return {
    id: row.id,
    author: row.author === "admin" ? "admin" : "customer",
    body: row.body,
    adminLabel: row.adminLabel,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Фильтр владельца диалога; null — у гостя нет токена. */
function ownerFilter(
  viewer: SupportViewer,
): { userId: string } | { accessTokenHash: string } | null {
  if (viewer.kind === "user") return { userId: viewer.userId };
  if (!viewer.token) return null;
  return { accessTokenHash: hashSupportToken(viewer.token) };
}

function ownsConversation(
  viewer: SupportViewer,
  row: Pick<SupportConversationRow, "userId" | "accessTokenHash">,
): boolean {
  if (viewer.kind === "user") return row.userId === viewer.userId;
  if (!viewer.token) return false;
  return row.accessTokenHash === hashSupportToken(viewer.token);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

async function listMessages(conversationId: string): Promise<SupportMessageView[]> {
  const rows = await db.supportMessage.findMany({
    where: { conversationId },
    orderBy: MESSAGE_ORDER,
  });
  return rows.map(toMessageView);
}

/** Последний диалог зрителя: открытый приоритетнее, иначе последний закрытый. */
export async function getCustomerConversation(
  viewer: SupportViewer,
): Promise<SupportConversationThread | null> {
  const owner = ownerFilter(viewer);
  if (!owner) return null;
  const open = await db.supportConversation.findFirst({
    where: { ...owner, status: "open" },
    orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
  });
  const conversation =
    open ??
    (await db.supportConversation.findFirst({
      where: { ...owner, status: "closed" },
      orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
    }));
  if (!conversation) return null;
  return {
    conversation: toConversationView(conversation),
    messages: await listMessages(conversation.id),
  };
}

/**
 * Первый контакт: если у зрителя уже есть открытый диалог — вернуть его.
 * Иначе создать диалог и первое сообщение; новый гость получает сырой токен.
 */
export async function createConversationWithMessage(
  input: CreateConversationInput,
): Promise<CreateConversationResult> {
  const { viewer } = input;
  const owner = ownerFilter(viewer);
  return db.$transaction(async (tx) => {
    if (owner) {
      const existing = await tx.supportConversation.findFirst({
        where: { ...owner, status: "open" },
        orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
      });
      if (existing) {
        const messages = await tx.supportMessage.findMany({
          where: { conversationId: existing.id },
          orderBy: MESSAGE_ORDER,
        });
        return {
          token: null,
          created: false,
          conversation: toConversationView(existing),
          messages: messages.map(toMessageView),
        };
      }
    }

    const now = new Date();
    const token = viewer.kind === "guest" ? newSupportToken() : null;
    // Заказ привязывается только к диалогу вошедшего покупателя.
    const order = viewer.kind === "user" ? input.order : null;
    const conversation = await tx.supportConversation.create({
      data: {
        userId: viewer.kind === "user" ? viewer.userId : null,
        guestName: viewer.kind === "user" ? viewer.name : (input.guest?.guestName ?? ""),
        contactEmail:
          viewer.kind === "user" ? viewer.email : (input.guest?.contactEmail ?? ""),
        contactPhone:
          viewer.kind === "user" ? viewer.phone : (input.guest?.contactPhone ?? ""),
        accessTokenHash: token ? hashSupportToken(token) : null,
        orderId: order?.id ?? null,
        orderNumber: order?.number ?? null,
        status: "open",
        sourcePage: input.sourcePage ?? "",
        adminUnread: 1,
        lastMessageAt: now,
        createdAt: now,
      },
    });
    const message = await tx.supportMessage.create({
      data: {
        conversationId: conversation.id,
        author: "customer",
        body: input.body,
        clientId: input.clientId,
        createdAt: now,
      },
    });
    return {
      token,
      created: true,
      conversation: toConversationView(conversation),
      messages: [toMessageView(message)],
    };
  });
}

async function addMessageWithIdempotency(
  conversationId: string,
  clientId: string,
  attempt: () => Promise<AddMessageResult>,
): Promise<AddMessageResult> {
  try {
    return await attempt();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await db.supportMessage.findUnique({
      where: { conversationId_clientId: { conversationId, clientId } },
    });
    if (!existing) throw error;
    return { ok: true, message: toMessageView(existing), created: false };
  }
}

export async function addCustomerMessage(input: {
  viewer: SupportViewer;
  conversationId: string;
  body: string;
  clientId: string;
}): Promise<AddMessageResult> {
  const { viewer, conversationId, body, clientId } = input;
  return addMessageWithIdempotency(conversationId, clientId, () =>
    db.$transaction(async (tx) => {
      const conversation = await tx.supportConversation.findUnique({
        where: { id: conversationId },
      });
      if (!conversation || !ownsConversation(viewer, conversation)) {
        return { ok: false, reason: "not_found" } as const;
      }
      const existing = await tx.supportMessage.findUnique({
        where: { conversationId_clientId: { conversationId, clientId } },
      });
      if (existing) {
        return { ok: true, message: toMessageView(existing), created: false } as const;
      }
      if (conversation.status === "closed") {
        return { ok: false, reason: "closed" } as const;
      }
      const now = new Date();
      const message = await tx.supportMessage.create({
        data: {
          conversationId,
          author: "customer",
          body,
          clientId,
          createdAt: now,
        },
      });
      await tx.supportConversation.update({
        where: { id: conversationId },
        data: { adminUnread: { increment: 1 }, lastMessageAt: now },
      });
      return { ok: true, message: toMessageView(message), created: true } as const;
    }),
  );
}

export async function addAdminMessage(input: AddAdminMessageInput): Promise<AddMessageResult> {
  const { conversationId, body, clientId, adminLabel } = input;
  return addMessageWithIdempotency(conversationId, clientId, () =>
    db.$transaction(async (tx) => {
      const conversation = await tx.supportConversation.findUnique({
        where: { id: conversationId },
      });
      if (!conversation) {
        return { ok: false, reason: "not_found" } as const;
      }
      const existing = await tx.supportMessage.findUnique({
        where: { conversationId_clientId: { conversationId, clientId } },
      });
      if (existing) {
        return { ok: true, message: toMessageView(existing), created: false } as const;
      }
      if (conversation.status === "closed") {
        return { ok: false, reason: "closed" } as const;
      }
      const now = new Date();
      const message = await tx.supportMessage.create({
        data: {
          conversationId,
          author: "admin",
          body,
          adminLabel,
          source: "site",
          clientId,
          createdAt: now,
        },
      });
      await tx.supportConversation.update({
        where: { id: conversationId },
        data: { adminUnread: 0, lastMessageAt: now },
      });
      return { ok: true, message: toMessageView(message), created: true } as const;
    }),
  );
}

/** Ответ оператора из темы Telegram: идемпотентность по telegramMessageId. */
export async function addTelegramAdminMessage(
  input: AddTelegramAdminMessageInput,
): Promise<AddTelegramAdminMessageResult> {
  const { chatId, threadId, telegramMessageId, body, adminLabel } = input;
  try {
    return await db.$transaction(async (tx) => {
      const conversation = await tx.supportConversation.findUnique({
        where: {
          telegramChatId_telegramThreadId: {
            telegramChatId: chatId,
            telegramThreadId: threadId,
          },
        },
      });
      if (!conversation) return "unknown" as const;
      const existing = await tx.supportMessage.findUnique({
        where: { telegramMessageId },
      });
      if (existing) return "duplicate" as const;
      if (conversation.status === "closed") return "closed" as const;
      const now = new Date();
      await tx.supportMessage.create({
        data: {
          conversationId: conversation.id,
          author: "admin",
          body,
          adminLabel,
          source: "telegram",
          telegramMessageId,
          createdAt: now,
        },
      });
      await tx.supportConversation.update({
        where: { id: conversation.id },
        data: { adminUnread: 0, lastMessageAt: now },
      });
      return "added" as const;
    });
  } catch (error) {
    if (isUniqueViolation(error)) return "duplicate";
    throw error;
  }
}

export async function listSupportConversations({
  status,
}: {
  status: SupportConversationStatus | "all";
}): Promise<SupportConversationListItem[]> {
  const rows = await db.supportConversation.findMany({
    where: status === "all" ? {} : { status },
    orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
    take: 100,
    include: {
      messages: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 1,
      },
    },
  });
  return rows.map((row) => {
    const last = row.messages[0];
    return {
      ...toDetailView(row),
      lastMessage: last ? toMessageView(last) : null,
    };
  });
}

export async function getSupportConversationForAdmin(
  id: string,
): Promise<{ conversation: SupportConversationDetailView; messages: SupportMessageView[] } | null> {
  const row = await db.supportConversation.findUnique({
    where: { id },
    include: { messages: { orderBy: MESSAGE_ORDER } },
  });
  if (!row) return null;
  return {
    conversation: toDetailView(row),
    messages: row.messages.map(toMessageView),
  };
}

export async function markSupportConversationRead(id: string): Promise<boolean> {
  const result = await db.supportConversation.updateMany({
    where: { id },
    data: { adminUnread: 0 },
  });
  return result.count > 0;
}

export interface SupportMirrorSource {
  conversation: {
    id: string;
    displayName: string;
    orderNumber: string | null;
    userId: string | null;
    orderId: string | null;
    telegramChatId: string | null;
    telegramThreadId: number | null;
  };
  message: { author: "customer" | "admin"; body: string; source: string };
  first: boolean;
}

/** Данные для зеркала сообщения в Telegram: диалог, сообщение и признак первого. */
export async function loadSupportMirrorSource(
  conversationId: string,
  messageId: string,
): Promise<SupportMirrorSource | null> {
  const conversation = await db.supportConversation.findUnique({
    where: { id: conversationId },
    include: { user: { select: { name: true } } },
  });
  if (!conversation) return null;
  const message = await db.supportMessage.findUnique({ where: { id: messageId } });
  if (!message || message.conversationId !== conversationId) return null;
  const earlier = await db.supportMessage.findFirst({
    where: {
      conversationId,
      OR: [
        { createdAt: { lt: message.createdAt } },
        { createdAt: message.createdAt, id: { lt: message.id } },
      ],
    },
    select: { id: true },
  });
  return {
    conversation: {
      id: conversation.id,
      displayName: conversation.guestName || conversation.user?.name || "",
      orderNumber: conversation.orderNumber,
      userId: conversation.userId,
      orderId: conversation.orderId,
      telegramChatId: conversation.telegramChatId,
      telegramThreadId: conversation.telegramThreadId,
    },
    message: {
      author: message.author === "admin" ? "admin" : "customer",
      body: message.body,
      source: message.source,
    },
    first: earlier === null,
  };
}

export async function setSupportConversationTelegramTopic(
  conversationId: string,
  chatId: string,
  threadId: number,
): Promise<void> {
  await db.supportConversation.update({
    where: { id: conversationId },
    data: { telegramChatId: chatId, telegramThreadId: threadId },
  });
}

export async function setSupportConversationStatus(
  id: string,
  status: SupportConversationStatus,
): Promise<boolean> {
  const result = await db.supportConversation.updateMany({
    where: { id },
    data: { status, closedAt: status === "closed" ? new Date() : null },
  });
  return result.count > 0;
}
