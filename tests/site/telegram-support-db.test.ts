// Telegram-зеркало поддержки и приём ответов оператора (реальная тестовая БД).
// Сеть заблокирована guard'ом tests/setup.ts: в тестах зеркала fetch подменён.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { addCustomerMessage, createConversationWithMessage, setSupportConversationStatus } from "@/lib/support/store";
import { formatRub } from "@/lib/telegram";
import { mirrorSupportMessage, receiveTelegramAdminMessage } from "@/lib/telegram-support";
import { startFakeOrders, type FakeOrders } from "./helpers/fake-orders";

const SUPPORT_CHAT = "-100777";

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

const previousEnv = {
  supportChatId: process.env.TELEGRAM_SUPPORT_CHAT_ID,
  botToken: process.env.TELEGRAM_BOT_TOKEN,
  ordersUrl: process.env.ORDERS_URL,
  publicSiteUrl: process.env.PUBLIC_SITE_URL,
};

let fakeOrders: FakeOrders | null = null;
let sequence = 0;

function uniqueClientId(prefix: string): string {
  sequence += 1;
  return `${prefix}-${Date.now()}-${sequence}`;
}

async function guestConversation(body = "Привет") {
  return createConversationWithMessage({
    viewer: { kind: "guest", token: null },
    guest: { guestName: "Гостья", contactEmail: "guest@example.com", contactPhone: "" },
    body,
    clientId: uniqueClientId("conv"),
  });
}

async function setTopic(conversationId: string, threadId = 42): Promise<void> {
  await db.supportConversation.update({
    where: { id: conversationId },
    data: { telegramChatId: SUPPORT_CHAT, telegramThreadId: threadId },
  });
}

interface TelegramCall {
  method: string;
  body: Record<string, unknown>;
}

const realFetch = globalThis.fetch;

function mockTelegramFetch(topicThreadId = 77, delayMs = 0): TelegramCall[] {
  const calls: TelegramCall[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (!url.includes("api.telegram.org")) return realFetch(input, init);
    const method = url.split("/").pop() ?? "";
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ method, body });
    if (delayMs > 0 && method === "createForumTopic") {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    const result =
      method === "createForumTopic"
        ? { ok: true, result: { message_thread_id: topicThreadId, name: body.name } }
        : { ok: true, result: { message_id: 900 + calls.length } };
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  return calls;
}

beforeAll(async () => {
  fakeOrders = await startFakeOrders((request) => {
    const url = new URL(request.path, "http://localhost");
    if (url.searchParams.get("userId") === "buyer-1") {
      return { body: { orders: [ORDER_OWN] } };
    }
    return { body: { orders: [] } };
  });
  process.env.ORDERS_URL = fakeOrders.url;
  delete process.env.PUBLIC_SITE_URL;
});

afterAll(async () => {
  fakeOrders?.close();
  if (previousEnv.supportChatId === undefined) delete process.env.TELEGRAM_SUPPORT_CHAT_ID;
  else process.env.TELEGRAM_SUPPORT_CHAT_ID = previousEnv.supportChatId;
  if (previousEnv.botToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
  else process.env.TELEGRAM_BOT_TOKEN = previousEnv.botToken;
  if (previousEnv.ordersUrl === undefined) delete process.env.ORDERS_URL;
  else process.env.ORDERS_URL = previousEnv.ordersUrl;
  if (previousEnv.publicSiteUrl === undefined) delete process.env.PUBLIC_SITE_URL;
  else process.env.PUBLIC_SITE_URL = previousEnv.publicSiteUrl;
  await db.supportMessage.deleteMany();
  await db.supportConversation.deleteMany();
  await db.user.deleteMany({ where: { id: "buyer-1" } });
});

beforeEach(async () => {
  await db.supportMessage.deleteMany();
  await db.supportConversation.deleteMany();
  process.env.TELEGRAM_SUPPORT_CHAT_ID = SUPPORT_CHAT;
  delete process.env.TELEGRAM_BOT_TOKEN;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("receiveTelegramAdminMessage", () => {
  it("чужой chatId → ignored, сообщений нет", async () => {
    const created = await guestConversation();
    await setTopic(created.conversation.id);

    expect(
      await receiveTelegramAdminMessage({
        chatId: "-100999",
        threadId: 42,
        messageId: 1001,
        text: "Ответ",
        username: "operator",
      }),
    ).toBe("ignored");
    expect(await db.supportMessage.count()).toBe(1);
  });

  it("без TELEGRAM_SUPPORT_CHAT_ID → ignored", async () => {
    const created = await guestConversation();
    await setTopic(created.conversation.id);
    delete process.env.TELEGRAM_SUPPORT_CHAT_ID;

    expect(
      await receiveTelegramAdminMessage({
        chatId: SUPPORT_CHAT,
        threadId: 42,
        messageId: 1001,
        text: "Ответ",
        username: "operator",
      }),
    ).toBe("ignored");
    expect(await db.supportMessage.count()).toBe(1);
  });

  it("без threadId, с пустым или слишком длинным текстом → ignored", async () => {
    const created = await guestConversation();
    await setTopic(created.conversation.id);

    expect(
      await receiveTelegramAdminMessage({
        chatId: SUPPORT_CHAT,
        messageId: 1001,
        text: "Ответ",
        username: "operator",
      }),
    ).toBe("ignored");
    expect(
      await receiveTelegramAdminMessage({
        chatId: SUPPORT_CHAT,
        threadId: 42,
        messageId: 1002,
        text: "   ",
        username: "operator",
      }),
    ).toBe("ignored");
    expect(
      await receiveTelegramAdminMessage({
        chatId: SUPPORT_CHAT,
        threadId: 42,
        messageId: 1003,
        text: "а".repeat(4001),
        username: "operator",
      }),
    ).toBe("ignored");
    expect(await db.supportMessage.count()).toBe(1);
  });

  it("неизвестная тема → unknown", async () => {
    const created = await guestConversation();
    await setTopic(created.conversation.id, 42);

    expect(
      await receiveTelegramAdminMessage({
        chatId: SUPPORT_CHAT,
        threadId: 99,
        messageId: 1001,
        text: "Ответ",
        username: "operator",
      }),
    ).toBe("unknown");
    expect(await db.supportMessage.count()).toBe(1);
  });

  it("валидная тема открытого диалога: добавляет ответ, сбрасывает adminUnread, дубль по messageId", async () => {
    const created = await guestConversation("Привет");
    const token = created.token ?? "";
    await addCustomerMessage({
      viewer: { kind: "guest", token },
      conversationId: created.conversation.id,
      body: "Ещё вопрос",
      clientId: "m1",
    });
    await setTopic(created.conversation.id, 42);
    expect(
      (await db.supportConversation.findUnique({ where: { id: created.conversation.id } }))?.adminUnread,
    ).toBe(2);

    const result = await receiveTelegramAdminMessage({
      chatId: SUPPORT_CHAT,
      threadId: 42,
      messageId: 1001,
      text: "  Ответ из Telegram  ",
      username: "operator",
    });
    expect(result).toBe("added");
    const saved = await db.supportMessage.findFirst({ where: { telegramMessageId: 1001 } });
    expect(saved).toMatchObject({
      conversationId: created.conversation.id,
      author: "admin",
      body: "Ответ из Telegram",
      adminLabel: "@operator",
      source: "telegram",
    });
    expect(
      (await db.supportConversation.findUnique({ where: { id: created.conversation.id } }))?.adminUnread,
    ).toBe(0);

    expect(
      await receiveTelegramAdminMessage({
        chatId: SUPPORT_CHAT,
        threadId: 42,
        messageId: 1001,
        text: "Повтор",
        username: "operator",
      }),
    ).toBe("duplicate");
    expect(
      await db.supportMessage.count({ where: { conversationId: created.conversation.id } }),
    ).toBe(3);
  });

  it("без username подпись «Оператор»", async () => {
    const created = await guestConversation();
    await setTopic(created.conversation.id, 42);

    expect(
      await receiveTelegramAdminMessage({
        chatId: SUPPORT_CHAT,
        threadId: 42,
        messageId: 1002,
        text: "Ответ",
      }),
    ).toBe("added");
    expect(
      (await db.supportMessage.findFirst({ where: { telegramMessageId: 1002 } }))?.adminLabel,
    ).toBe("Оператор");
  });

  it("закрытый диалог → closed", async () => {
    const created = await guestConversation();
    await setTopic(created.conversation.id, 42);
    await setSupportConversationStatus(created.conversation.id, "closed");

    expect(
      await receiveTelegramAdminMessage({
        chatId: SUPPORT_CHAT,
        threadId: 42,
        messageId: 1003,
        text: "Ответ",
        username: "operator",
      }),
    ).toBe("closed");
    expect(await db.supportMessage.count()).toBe(1);
  });
});

describe("mirrorSupportMessage", () => {
  it("без TELEGRAM_SUPPORT_CHAT_ID → false без сетевых вызовов", async () => {
    const created = await guestConversation();
    delete process.env.TELEGRAM_SUPPORT_CHAT_ID;
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    expect(
      await mirrorSupportMessage(created.conversation.id, created.messages[0]?.id ?? ""),
    ).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(
      (await db.supportConversation.findUnique({ where: { id: created.conversation.id } }))
        ?.telegramThreadId,
    ).toBeNull();
  });

  it("сообщение source telegram → false без сетевых вызовов", async () => {
    const created = await guestConversation();
    const telegramMessage = await db.supportMessage.create({
      data: {
        conversationId: created.conversation.id,
        author: "admin",
        body: "Из Telegram",
        adminLabel: "@operator",
        source: "telegram",
        telegramMessageId: 777,
      },
    });
    process.env.TELEGRAM_BOT_TOKEN = "test-token";
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    expect(await mirrorSupportMessage(created.conversation.id, telegramMessage.id)).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("создаёт тему и шлёт сообщение в неё; следующее сообщение переиспользует тему", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "test-token";
    const created = await guestConversation("Привет");
    const second = await addCustomerMessage({
      viewer: { kind: "guest", token: created.token ?? "" },
      conversationId: created.conversation.id,
      body: "Второй вопрос",
      clientId: "m2",
    });
    if (!second.ok) throw new Error("expected ok");
    const calls = mockTelegramFetch(77);

    expect(
      await mirrorSupportMessage(created.conversation.id, created.messages[0]?.id ?? ""),
    ).toBe(true);
    expect(await mirrorSupportMessage(created.conversation.id, second.message.id)).toBe(true);

    expect(calls.map((call) => call.method)).toEqual([
      "createForumTopic",
      "sendMessage",
      "sendMessage",
    ]);
    expect(calls[0]?.body).toEqual({
      chat_id: SUPPORT_CHAT,
      name: `Гостья #${created.conversation.id}`,
    });
    expect(calls[1]?.body).toMatchObject({
      chat_id: SUPPORT_CHAT,
      message_thread_id: 77,
      text: "Покупатель: Привет",
    });
    expect(calls[2]?.body).toMatchObject({
      chat_id: SUPPORT_CHAT,
      message_thread_id: 77,
      text: "Покупатель: Второй вопрос",
    });
    const raw = await db.supportConversation.findUnique({
      where: { id: created.conversation.id },
    });
    expect(raw).toMatchObject({ telegramChatId: SUPPORT_CHAT, telegramThreadId: 77 });
  });

  it("два быстрых сообщения не создают две темы", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "test-token";
    const created = await guestConversation("Первое");
    const second = await addCustomerMessage({
      viewer: { kind: "guest", token: created.token ?? "" },
      conversationId: created.conversation.id,
      body: "Второе",
      clientId: "m3",
    });
    if (!second.ok) throw new Error("expected ok");
    const calls = mockTelegramFetch(88, 20);

    const results = await Promise.all([
      mirrorSupportMessage(created.conversation.id, created.messages[0]?.id ?? ""),
      mirrorSupportMessage(created.conversation.id, second.message.id),
    ]);
    expect(results).toEqual([true, true]);
    expect(calls.filter((call) => call.method === "createForumTopic")).toHaveLength(1);
    expect(
      calls.filter((call) => call.method === "sendMessage").map((call) => call.body.text),
    ).toEqual(["Покупатель: Первое", "Покупатель: Второе"]);
  });

  it("первое сообщение диалога с заказом: номер, статус и сумма без позиций и контактов", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "test-token";
    await db.user.upsert({
      where: { id: "buyer-1" },
      update: {},
      create: {
        id: "buyer-1",
        name: "Анна",
        email: "buyer-1@example.com",
        phone: "+79990001122",
      },
    });
    const created = await createConversationWithMessage({
      viewer: {
        kind: "user",
        userId: "buyer-1",
        name: "Анна",
        email: "anna@example.com",
        phone: "+79990001122",
      },
      order: { id: "order-own", number: "КМ-100001" },
      body: "Где заказ?",
      clientId: uniqueClientId("user-conv"),
    });
    const second = await addCustomerMessage({
      viewer: {
        kind: "user",
        userId: "buyer-1",
        name: "Анна",
        email: "anna@example.com",
        phone: "+79990001122",
      },
      conversationId: created.conversation.id,
      body: "Ещё вопрос",
      clientId: uniqueClientId("user-msg"),
    });
    if (!second.ok) throw new Error("expected ok");
    const calls = mockTelegramFetch(55);

    expect(
      await mirrorSupportMessage(created.conversation.id, created.messages[0]?.id ?? ""),
    ).toBe(true);
    expect(await mirrorSupportMessage(created.conversation.id, second.message.id)).toBe(true);

    expect(calls[0]?.body).toEqual({ chat_id: SUPPORT_CHAT, name: "КМ-100001 · Анна" });
    const firstText = String(calls[1]?.body.text ?? "");
    expect(firstText).toContain("Заказ КМ-100001");
    expect(firstText).toContain("Статус: Отправлен");
    expect(firstText).toContain(`Сумма: ${formatRub(4990)}`);
    expect(firstText).toContain("Покупатель: Где заказ?");
    for (const secret of ["Кукла Барби", "Секретная", "+79990001122", "anna@example.com"]) {
      expect(firstText).not.toContain(secret);
    }
    expect(String(calls[2]?.body.text ?? "")).toBe("Покупатель: Ещё вопрос");
  });

  it("сбой создания темы → false, тема не сохраняется, ошибка не бросается", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "test-token";
    const created = await guestConversation();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: false, description: "chat not found" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    );

    expect(
      await mirrorSupportMessage(created.conversation.id, created.messages[0]?.id ?? ""),
    ).toBe(false);
    const raw = await db.supportConversation.findUnique({
      where: { id: created.conversation.id },
    });
    expect(raw).toMatchObject({ telegramChatId: null, telegramThreadId: null });
    expect(errorSpy).toHaveBeenCalled();
  });
});
