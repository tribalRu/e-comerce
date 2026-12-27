import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { hashSupportToken } from "@/lib/support/access";
import { loadSupportOrder, verifySupportOrder } from "@/lib/support/orders";
import {
  addAdminMessage,
  addCustomerMessage,
  addTelegramAdminMessage,
  createConversationWithMessage,
  getCustomerConversation,
  getSupportConversationForAdmin,
  listSupportConversations,
  markSupportConversationRead,
  setSupportConversationStatus,
} from "@/lib/support/store";
import { resolveSupportViewer, type SupportViewer } from "@/lib/support/viewer";
import { startFakeOrders, type FakeOrders } from "./helpers/fake-orders";

const ORIGIN = "http://localhost:3000";

function guest(token: string | null): SupportViewer {
  return { kind: "guest", token };
}

function user(
  userId: string,
  name = "Анна",
  email = "anna@example.com",
  phone = "+79990001122",
): SupportViewer {
  return { kind: "user", userId, name, email, phone };
}

let userSequence = 0;
const createdUserIds: string[] = [];
const createdEmails: string[] = [];

async function createTestUser(): Promise<string> {
  userSequence += 1;
  const id = `support-test-user-${Date.now()}-${userSequence}`;
  await db.user.create({
    data: { id, name: "Анна", email: `${id}@example.com`, phone: "+79990001122" },
  });
  createdUserIds.push(id);
  return id;
}

const ORDER_OWN = {
  id: "order-own",
  number: "КМ-100001",
  userId: "buyer-1",
  status: "shipped",
  delivery: "courier",
  payment: "card",
  customerName: "Анна",
  phone: "+79990001122",
  email: "anna@example.com",
  address: "г. Томск, ул. Секретная, 1",
  comment: null,
  total: 4990,
  createdAt: "2026-12-01T10:00:00.000Z",
  items: [
    {
      id: "item-1",
      productId: 1,
      name: "Кукла Барби",
      price: 2495,
      image: "/images/doll.jpg",
      quantity: 2,
      withShipper: false,
      shipperFee: 0,
      prepaymentAmount: 0,
    },
  ],
};

const ORDER_OTHER = {
  ...ORDER_OWN,
  id: "order-other",
  number: "КМ-100002",
  userId: "buyer-2",
  address: "г. Москва, ул. Чужая, 2",
  phone: "+79995556677",
  email: "other@example.com",
};

let fake: FakeOrders | null = null;
let previousOrdersUrl: string | undefined;
let ordersHttpStatus = 200;

beforeAll(async () => {
  fake = await startFakeOrders((request) => {
    if (ordersHttpStatus !== 200) {
      return { status: ordersHttpStatus, body: { error: "orders failed" } };
    }
    const url = new URL(request.path, "http://localhost");
    const userId = url.searchParams.get("userId");
    if (userId === "buyer-1") return { body: { orders: [ORDER_OWN] } };
    if (userId === "buyer-2") return { body: { orders: [ORDER_OTHER] } };
    return { body: { orders: [] } };
  });
  previousOrdersUrl = process.env.ORDERS_URL;
  process.env.ORDERS_URL = fake.url;
});

afterAll(async () => {
  fake?.close();
  if (previousOrdersUrl === undefined) delete process.env.ORDERS_URL;
  else process.env.ORDERS_URL = previousOrdersUrl;
  await db.supportMessage.deleteMany();
  await db.supportConversation.deleteMany();
  await db.user.deleteMany({
    where: { OR: [{ id: { in: createdUserIds } }, { email: { in: createdEmails } }] },
  });
});

beforeEach(async () => {
  ordersHttpStatus = 200;
  await db.supportMessage.deleteMany();
  await db.supportConversation.deleteMany();
});

describe("хранилище диалогов", () => {
  it("гость создаёт диалог с первым сообщением; свой токен видит его, чужой — нет", async () => {
    const created = await createConversationWithMessage({
      viewer: guest(null),
      guest: {
        guestName: "Гостья",
        contactEmail: "guest@example.com",
        contactPhone: "+79990000000",
      },
      body: "Здравствуйте",
      clientId: "c1",
      sourcePage: "/product/barbie",
    });
    expect(created.created).toBe(true);
    expect(created.token).toEqual(expect.any(String));
    expect(created.conversation).toMatchObject({
      status: "open",
      orderNumber: null,
      closedAt: null,
    });
    expect(created.conversation.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
    expect(created.messages).toHaveLength(1);
    expect(created.messages[0]).toMatchObject({
      author: "customer",
      body: "Здравствуйте",
      adminLabel: "",
    });

    const token = created.token ?? "";
    const raw = await db.supportConversation.findUnique({
      where: { id: created.conversation.id },
    });
    expect(raw?.accessTokenHash).toBe(hashSupportToken(token));
    expect(raw?.guestName).toBe("Гостья");
    expect(raw?.contactEmail).toBe("guest@example.com");
    expect(raw?.contactPhone).toBe("+79990000000");
    expect(raw?.userId).toBeNull();
    expect(raw?.sourcePage).toBe("/product/barbie");
    expect(raw?.adminUnread).toBe(1);

    const loaded = await getCustomerConversation(guest(token));
    expect(loaded?.conversation.id).toBe(created.conversation.id);
    expect(loaded?.messages.map((message) => message.body)).toEqual(["Здравствуйте"]);
    expect(await getCustomerConversation(guest("other-token"))).toBeNull();
    expect(await getCustomerConversation(guest(null))).toBeNull();
  });

  it("повторный старт с тем же токеном возвращает открытый диалог без нового сообщения", async () => {
    const created = await createConversationWithMessage({
      viewer: guest(null),
      guest: { guestName: "Гостья", contactEmail: "guest@example.com", contactPhone: "" },
      body: "Первое",
      clientId: "c1",
    });
    const token = created.token ?? "";
    const again = await createConversationWithMessage({
      viewer: guest(token),
      guest: { guestName: "Гостья", contactEmail: "guest@example.com", contactPhone: "" },
      body: "Второе",
      clientId: "c2",
    });
    expect(again.created).toBe(false);
    expect(again.token).toBeNull();
    expect(again.conversation.id).toBe(created.conversation.id);
    expect(again.messages).toHaveLength(1);
    expect(await db.supportMessage.count()).toBe(1);
  });

  it("пользовательский диалог: имя и контакты из viewer, заказ сохраняется; чужой userId не видит", async () => {
    const userId = await createTestUser();
    const created = await createConversationWithMessage({
      viewer: user(userId),
      order: { id: "order-own", number: "КМ-100001" },
      body: "Где мой заказ?",
      clientId: "c1",
      sourcePage: "/account",
    });
    expect(created.token).toBeNull();
    expect(created.conversation.orderNumber).toBe("КМ-100001");

    const raw = await db.supportConversation.findUnique({
      where: { id: created.conversation.id },
    });
    expect(raw).toMatchObject({
      userId,
      guestName: "Анна",
      contactEmail: "anna@example.com",
      contactPhone: "+79990001122",
      orderId: "order-own",
      orderNumber: "КМ-100001",
      accessTokenHash: null,
    });

    const own = await getCustomerConversation(user(userId));
    expect(own?.conversation.id).toBe(created.conversation.id);

    const otherId = await createTestUser();
    expect(await getCustomerConversation(user(otherId))).toBeNull();
    expect(
      await addCustomerMessage({
        viewer: user(otherId),
        conversationId: created.conversation.id,
        body: "Чужое сообщение",
        clientId: "foreign-1",
      }),
    ).toEqual({ ok: false, reason: "not_found" });
    expect(
      await addCustomerMessage({
        viewer: guest("some-token"),
        conversationId: created.conversation.id,
        body: "Чужое сообщение",
        clientId: "foreign-2",
      }),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("чужой userId не может писать в гостевой диалог по токену", async () => {
    const created = await createConversationWithMessage({
      viewer: guest(null),
      guest: { guestName: "Гостья", contactEmail: "guest@example.com", contactPhone: "" },
      body: "Привет",
      clientId: "c1",
    });
    const otherId = await createTestUser();
    expect(
      await addCustomerMessage({
        viewer: user(otherId),
        conversationId: created.conversation.id,
        body: "Чужое",
        clientId: "x1",
      }),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("повторный clientId возвращает created: false и не создаёт второе сообщение", async () => {
    const created = await createConversationWithMessage({
      viewer: guest(null),
      guest: { guestName: "Гостья", contactEmail: "guest@example.com", contactPhone: "" },
      body: "Первое",
      clientId: "c1",
    });
    const token = created.token ?? "";
    const conversationId = created.conversation.id;

    const first = await addCustomerMessage({
      viewer: guest(token),
      conversationId,
      body: "Вопрос",
      clientId: "m1",
    });
    expect(first).toMatchObject({ ok: true, created: true });
    const repeat = await addCustomerMessage({
      viewer: guest(token),
      conversationId,
      body: "Вопрос",
      clientId: "m1",
    });
    expect(repeat).toMatchObject({ ok: true, created: false });
    if (first.ok && repeat.ok) expect(repeat.message.id).toBe(first.message.id);

    const loaded = await getCustomerConversation(guest(token));
    expect(loaded?.messages).toHaveLength(2);
    const raw = await db.supportConversation.findUnique({ where: { id: conversationId } });
    expect(raw?.adminUnread).toBe(2);
    expect(raw?.lastMessageAt.toISOString()).toBe(
      first.ok ? first.message.createdAt : "",
    );
  });

  it("закрытый диалог не принимает сообщения; повторное открытие очищает closedAt", async () => {
    const created = await createConversationWithMessage({
      viewer: guest(null),
      guest: { guestName: "Гостья", contactEmail: "guest@example.com", contactPhone: "" },
      body: "Первое",
      clientId: "c1",
    });
    const token = created.token ?? "";
    const conversationId = created.conversation.id;

    expect(await setSupportConversationStatus(conversationId, "closed")).toBe(true);
    const closedRaw = await db.supportConversation.findUnique({ where: { id: conversationId } });
    expect(closedRaw?.status).toBe("closed");
    expect(closedRaw?.closedAt).toBeInstanceOf(Date);

    expect(
      await addCustomerMessage({
        viewer: guest(token),
        conversationId,
        body: "После закрытия",
        clientId: "m2",
      }),
    ).toEqual({ ok: false, reason: "closed" });
    expect(
      await addAdminMessage({
        conversationId,
        body: "Ответ в закрытый",
        clientId: "a1",
        adminLabel: "Поддержка",
      }),
    ).toEqual({ ok: false, reason: "closed" });

    const closedView = await getCustomerConversation(guest(token));
    expect(closedView?.conversation.status).toBe("closed");
    expect(closedView?.conversation.closedAt).toEqual(
      closedRaw?.closedAt?.toISOString() ?? "",
    );

    expect(await setSupportConversationStatus(conversationId, "open")).toBe(true);
    const reopened = await db.supportConversation.findUnique({ where: { id: conversationId } });
    expect(reopened?.status).toBe("open");
    expect(reopened?.closedAt).toBeNull();

    expect(await setSupportConversationStatus("missing-id", "closed")).toBe(false);
    expect(await markSupportConversationRead("missing-id")).toBe(false);
  });

  it("открытый диалог приоритетнее закрытого; без открытого возвращается последний закрытый", async () => {
    const userId = await createTestUser();
    const first = await createConversationWithMessage({
      viewer: user(userId),
      body: "Первый",
      clientId: "c1",
    });
    await setSupportConversationStatus(first.conversation.id, "closed");
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await createConversationWithMessage({
      viewer: user(userId),
      body: "Второй",
      clientId: "c2",
    });
    expect(second.created).toBe(true);
    expect(second.conversation.id).not.toBe(first.conversation.id);

    const open = await getCustomerConversation(user(userId));
    expect(open?.conversation.id).toBe(second.conversation.id);
    expect(open?.conversation.status).toBe("open");

    await setSupportConversationStatus(second.conversation.id, "closed");
    const latestClosed = await getCustomerConversation(user(userId));
    expect(latestClosed?.conversation.id).toBe(second.conversation.id);
    expect(latestClosed?.conversation.status).toBe("closed");
  });

  it("ответ администратора сбрасывает adminUnread и идемпотентен по clientId", async () => {
    const created = await createConversationWithMessage({
      viewer: guest(null),
      guest: { guestName: "Гостья", contactEmail: "guest@example.com", contactPhone: "" },
      body: "Первое",
      clientId: "c1",
    });
    const token = created.token ?? "";
    const conversationId = created.conversation.id;
    await addCustomerMessage({
      viewer: guest(token),
      conversationId,
      body: "Второе",
      clientId: "m1",
    });
    expect(
      (await db.supportConversation.findUnique({ where: { id: conversationId } }))?.adminUnread,
    ).toBe(2);

    const adminMessage = await addAdminMessage({
      conversationId,
      body: "Ответ поддержки",
      clientId: "adm-1",
      adminLabel: "Поддержка",
    });
    expect(adminMessage).toMatchObject({ ok: true, created: true });
    if (adminMessage.ok) {
      expect(adminMessage.message).toMatchObject({
        author: "admin",
        body: "Ответ поддержки",
        adminLabel: "Поддержка",
      });
    }
    const raw = await db.supportConversation.findUnique({ where: { id: conversationId } });
    expect(raw?.adminUnread).toBe(0);
    if (adminMessage.ok) {
      expect(raw?.lastMessageAt.toISOString()).toBe(adminMessage.message.createdAt);
    }

    const repeat = await addAdminMessage({
      conversationId,
      body: "Ответ поддержки",
      clientId: "adm-1",
      adminLabel: "Поддержка",
    });
    expect(repeat).toMatchObject({ ok: true, created: false });
    if (adminMessage.ok && repeat.ok) expect(repeat.message.id).toBe(adminMessage.message.id);

    const messages = await db.supportMessage.findMany({ where: { conversationId } });
    expect(messages).toHaveLength(3);

    expect(
      await addAdminMessage({
        conversationId: "missing-id",
        body: "x",
        clientId: "adm-2",
        adminLabel: "Поддержка",
      }),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("markSupportConversationRead сбрасывает счётчик непрочитанных", async () => {
    const created = await createConversationWithMessage({
      viewer: guest(null),
      guest: { guestName: "Гостья", contactEmail: "guest@example.com", contactPhone: "" },
      body: "Привет",
      clientId: "c1",
    });
    expect(await markSupportConversationRead(created.conversation.id)).toBe(true);
    let raw = await db.supportConversation.findUnique({
      where: { id: created.conversation.id },
    });
    expect(raw?.adminUnread).toBe(0);

    await addCustomerMessage({
      viewer: guest(created.token ?? ""),
      conversationId: created.conversation.id,
      body: "Ещё вопрос",
      clientId: "m1",
    });
    raw = await db.supportConversation.findUnique({ where: { id: created.conversation.id } });
    expect(raw?.adminUnread).toBe(1);
    expect(await markSupportConversationRead(created.conversation.id)).toBe(true);
    raw = await db.supportConversation.findUnique({ where: { id: created.conversation.id } });
    expect(raw?.adminUnread).toBe(0);
  });

  it("addTelegramAdminMessage: добавляет, сбрасывает unread, ловит дубли, неизвестную тему и закрытый", async () => {
    const created = await createConversationWithMessage({
      viewer: guest(null),
      guest: { guestName: "Гостья", contactEmail: "guest@example.com", contactPhone: "" },
      body: "Привет",
      clientId: "c1",
    });
    const token = created.token ?? "";
    const conversationId = created.conversation.id;
    await addCustomerMessage({
      viewer: guest(token),
      conversationId,
      body: "Жду ответа",
      clientId: "m1",
    });
    await db.supportConversation.update({
      where: { id: conversationId },
      data: { telegramChatId: "chat-1", telegramThreadId: 42 },
    });
    expect(
      (await db.supportConversation.findUnique({ where: { id: conversationId } }))?.adminUnread,
    ).toBe(2);

    expect(
      await addTelegramAdminMessage({
        chatId: "chat-1",
        threadId: 42,
        telegramMessageId: 1001,
        body: "Ответ из Telegram",
        adminLabel: "@operator",
      }),
    ).toBe("added");

    const raw = await db.supportConversation.findUnique({ where: { id: conversationId } });
    expect(raw?.adminUnread).toBe(0);
    const telegramMessage = await db.supportMessage.findFirst({
      where: { telegramMessageId: 1001 },
    });
    expect(telegramMessage).toMatchObject({
      conversationId,
      author: "admin",
      body: "Ответ из Telegram",
      adminLabel: "@operator",
      source: "telegram",
    });

    const inWidget = await getCustomerConversation(guest(token));
    expect(inWidget?.messages.at(-1)).toMatchObject({
      author: "admin",
      body: "Ответ из Telegram",
      adminLabel: "@operator",
    });

    expect(
      await addTelegramAdminMessage({
        chatId: "chat-1",
        threadId: 42,
        telegramMessageId: 1001,
        body: "Повтор",
        adminLabel: "@operator",
      }),
    ).toBe("duplicate");
    expect(await db.supportMessage.count({ where: { conversationId } })).toBe(3);

    expect(
      await addTelegramAdminMessage({
        chatId: "chat-1",
        threadId: 99,
        telegramMessageId: 1002,
        body: "Не та тема",
        adminLabel: "@operator",
      }),
    ).toBe("unknown");
    expect(
      await addTelegramAdminMessage({
        chatId: "chat-2",
        threadId: 42,
        telegramMessageId: 1003,
        body: "Не тот чат",
        adminLabel: "@operator",
      }),
    ).toBe("unknown");

    await setSupportConversationStatus(conversationId, "closed");
    expect(
      await addTelegramAdminMessage({
        chatId: "chat-1",
        threadId: 42,
        telegramMessageId: 1004,
        body: "В закрытый",
        adminLabel: "@operator",
      }),
    ).toBe("closed");
    expect(
      await addTelegramAdminMessage({
        chatId: "chat-1",
        threadId: 42,
        telegramMessageId: 1001,
        body: "Повтор после закрытия",
        adminLabel: "@operator",
      }),
    ).toBe("duplicate");
  });

  it("listSupportConversations: сортировка по lastMessageAt desc, последнее сообщение, фильтр и adminUnread", async () => {
    const older = await createConversationWithMessage({
      viewer: guest(null),
      guest: { guestName: "Старая", contactEmail: "old@example.com", contactPhone: "" },
      body: "Старое сообщение",
      clientId: "c1",
    });
    const newer = await createConversationWithMessage({
      viewer: guest(null),
      guest: { guestName: "Новая", contactEmail: "new@example.com", contactPhone: "" },
      body: "Новое сообщение",
      clientId: "c2",
    });
    await db.supportConversation.update({
      where: { id: older.conversation.id },
      data: {
        lastMessageAt: new Date("2026-01-01T10:00:00.000Z"),
        adminUnread: 3,
        orderNumber: "КМ-77",
      },
    });
    await db.supportConversation.update({
      where: { id: newer.conversation.id },
      data: { lastMessageAt: new Date("2026-01-02T10:00:00.000Z"), adminUnread: 1 },
    });
    await addAdminMessage({
      conversationId: newer.conversation.id,
      body: "Последний ответ",
      clientId: "adm-1",
      adminLabel: "Поддержка",
    });
    await db.supportConversation.update({
      where: { id: newer.conversation.id },
      data: { lastMessageAt: new Date("2026-01-03T10:00:00.000Z"), adminUnread: 0 },
    });
    await setSupportConversationStatus(older.conversation.id, "closed");

    const all = await listSupportConversations({ status: "all" });
    expect(all.map((item) => item.id)).toEqual([
      newer.conversation.id,
      older.conversation.id,
    ]);
    expect(all[0]).toMatchObject({
      guestName: "Новая",
      adminUnread: 0,
      lastMessage: { body: "Последний ответ", author: "admin" },
    });
    expect(all[1]).toMatchObject({
      guestName: "Старая",
      adminUnread: 3,
      orderNumber: "КМ-77",
      status: "closed",
      lastMessage: { body: "Старое сообщение", author: "customer" },
    });
    expect(typeof all[0]?.createdAt).toBe("string");

    const open = await listSupportConversations({ status: "open" });
    expect(open.map((item) => item.id)).toEqual([newer.conversation.id]);
    const closed = await listSupportConversations({ status: "closed" });
    expect(closed.map((item) => item.id)).toEqual([older.conversation.id]);
  });

  it("getSupportConversationForAdmin возвращает детали и сообщения по порядку; неизвестный — null", async () => {
    const userId = await createTestUser();
    const created = await createConversationWithMessage({
      viewer: user(userId),
      order: { id: "order-own", number: "КМ-100001" },
      body: "Первое",
      clientId: "c1",
      sourcePage: "/cart",
    });
    await addAdminMessage({
      conversationId: created.conversation.id,
      body: "Ответ",
      clientId: "adm-1",
      adminLabel: "Поддержка",
    });

    const detail = await getSupportConversationForAdmin(created.conversation.id);
    expect(detail?.conversation).toMatchObject({
      id: created.conversation.id,
      userId,
      guestName: "Анна",
      contactEmail: "anna@example.com",
      contactPhone: "+79990001122",
      sourcePage: "/cart",
      orderNumber: "КМ-100001",
      orderId: "order-own",
      status: "open",
      adminUnread: 0,
    });
    expect(detail?.messages.map((message) => message.author)).toEqual(["customer", "admin"]);
    expect(detail?.messages.map((message) => message.body)).toEqual(["Первое", "Ответ"]);
    expect(await getSupportConversationForAdmin("missing-id")).toBeNull();
  });
});

describe("адаптер заказов поддержки", () => {
  it("verifySupportOrder: свой заказ → ok, чужой → invalid", async () => {
    expect(await verifySupportOrder("buyer-1", "order-own")).toEqual({
      state: "ok",
      order: { id: "order-own", number: "КМ-100001" },
    });
    expect(await verifySupportOrder("buyer-1", "order-other")).toEqual({ state: "invalid" });
    expect(await verifySupportOrder("buyer-2", "order-own")).toEqual({ state: "invalid" });
  });

  it("verifySupportOrder и loadSupportOrder: HTTP 500 → unavailable", async () => {
    ordersHttpStatus = 500;
    expect(await verifySupportOrder("buyer-1", "order-own")).toEqual({ state: "unavailable" });
    expect(await loadSupportOrder("buyer-1", "order-own")).toEqual({ state: "unavailable" });
  });

  it("loadSupportOrder возвращает только состав { name, quantity }[] без контактов и адреса", async () => {
    const result = await loadSupportOrder("buyer-1", "order-own");
    expect(result).toEqual({
      state: "ok",
      order: {
        id: "order-own",
        number: "КМ-100001",
        status: "shipped",
        total: 4990,
        createdAt: "2026-12-01T10:00:00.000Z",
        items: [{ name: "Кукла Барби", quantity: 2 }],
      },
    });
    if (result.state !== "ok") throw new Error("expected ok");
    expect(Object.keys(result.order).sort()).toEqual([
      "createdAt",
      "id",
      "items",
      "number",
      "status",
      "total",
    ]);
    expect(Object.keys(result.order.items[0] ?? {}).sort()).toEqual(["name", "quantity"]);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("Секретная");
    expect(serialized).not.toContain("+79990001122");
    expect(serialized).not.toContain("anna@example.com");
    expect(await loadSupportOrder("buyer-1", "order-other")).toEqual({ state: "not_found" });
  });
});

describe("resolveSupportViewer", () => {
  it("гость: токен из cookie km_support или null", async () => {
    const withCookie = new NextRequest(`${ORIGIN}/api/support/conversation`, {
      headers: { cookie: "km_support=guest-token-1" },
    });
    expect(await resolveSupportViewer(withCookie)).toEqual({
      kind: "guest",
      token: "guest-token-1",
    });
    const withoutCookie = new NextRequest(`${ORIGIN}/api/support/conversation`);
    expect(await resolveSupportViewer(withoutCookie)).toEqual({ kind: "guest", token: null });
  });

  it("вошедший покупатель: данные из User", async () => {
    const email = `support-viewer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
    createdEmails.push(email);
    const signUp = await auth.api.signUpEmail({
      body: { email, password: "Support-Doll-2026", name: "Анна" },
    });
    await db.user.update({
      where: { email },
      data: { emailVerified: true, phone: "+79991234567" },
    });
    const signIn = await auth.api.signInEmail({
      body: { email, password: "Support-Doll-2026" },
      returnHeaders: true,
    });
    const cookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";
    const request = new NextRequest(`${ORIGIN}/api/support/conversation`, {
      headers: { cookie },
    });
    expect(await resolveSupportViewer(request)).toEqual({
      kind: "user",
      userId: signUp.user.id,
      name: "Анна",
      email,
      phone: "+79991234567",
    });
  });
});
