// Публичный API чата поддержки: доступность, диалог покупателя/гостя,
// старт диалога и отправка сообщений. Настройки доступности замоканы, чтобы
// не зависеть от singleton-строки SiteSettings в параллельных файлах.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { resetSupportRateLimits } from "@/lib/support/rate-limit";
import { setSupportConversationStatus } from "@/lib/support/store";
import { GET as getAvailability } from "@/app/api/support/availability/route";
import { GET as getConversation } from "@/app/api/support/conversation/route";
import { POST as createConversation } from "@/app/api/support/conversations/route";
import { POST as addMessage } from "@/app/api/support/conversations/[id]/messages/route";
import { startFakeOrders, type FakeOrders } from "./helpers/fake-orders";

const ORIGIN = "http://localhost:3000";
const SCHEDULE_TEXT = "Пн–Пт 10:00–19:00, Сб–Вс выходной";

const availabilityState = vi.hoisted(() => ({
  enabled: true,
  available: true,
  scheduleText: "Пн–Пт 10:00–19:00, Сб–Вс выходной",
}));

vi.mock("@/lib/support/availability", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/support/availability")>();
  return {
    ...actual,
    getSupportSettings: vi.fn(async () => ({
      enabled: availabilityState.enabled,
      available: availabilityState.available,
      scheduleText: availabilityState.scheduleText,
      schedule: actual.defaultSupportSchedule(),
    })),
  };
});

interface SupportConversationView {
  id: string;
  status: "open" | "closed";
  orderNumber: string | null;
  createdAt: string;
  closedAt: string | null;
}

interface SupportMessageView {
  id: string;
  author: "customer" | "admin";
  body: string;
  adminLabel: string;
  createdAt: string;
}

interface AvailabilityPayload {
  enabled: boolean;
  available: boolean;
  scheduleText: string;
}

interface CreatePayload {
  conversation: SupportConversationView;
  messages: SupportMessageView[];
}

interface ConversationPayload {
  availability: AvailabilityPayload;
  viewer: { kind: "user" | "guest" };
  conversation: SupportConversationView | null;
  messages: SupportMessageView[];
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

let fake: FakeOrders | null = null;
let previousOrdersUrl: string | undefined;
let previousTelegramChatId: string | undefined;
let ordersHttpStatus = 200;
let sequence = 0;
const createdEmails: string[] = [];

function id(prefix: string): string {
  sequence += 1;
  return `${prefix}-${Date.now()}-${sequence}`;
}

beforeAll(async () => {
  fake = await startFakeOrders((request) => {
    if (ordersHttpStatus !== 200) {
      return { status: ordersHttpStatus, body: { error: "orders failed" } };
    }
    const url = new URL(request.path, "http://localhost");
    if (url.searchParams.get("userId")) return { body: { orders: [ORDER_OWN] } };
    return { body: { orders: [] } };
  });
  previousOrdersUrl = process.env.ORDERS_URL;
  process.env.ORDERS_URL = fake.url;
  previousTelegramChatId = process.env.TELEGRAM_SUPPORT_CHAT_ID;
  delete process.env.TELEGRAM_SUPPORT_CHAT_ID;
});

afterAll(async () => {
  fake?.close();
  if (previousOrdersUrl === undefined) delete process.env.ORDERS_URL;
  else process.env.ORDERS_URL = previousOrdersUrl;
  if (previousTelegramChatId === undefined) delete process.env.TELEGRAM_SUPPORT_CHAT_ID;
  else process.env.TELEGRAM_SUPPORT_CHAT_ID = previousTelegramChatId;
  await db.supportMessage.deleteMany();
  await db.supportConversation.deleteMany();
  await db.user.deleteMany({ where: { email: { in: createdEmails } } });
});

beforeEach(async () => {
  ordersHttpStatus = 200;
  availabilityState.enabled = true;
  availabilityState.available = true;
  availabilityState.scheduleText = SCHEDULE_TEXT;
  resetSupportRateLimits();
  await db.supportMessage.deleteMany();
  await db.supportConversation.deleteMany();
});

function postRequest(
  path: string,
  body: unknown,
  options: { cookie?: string; origin?: string | null; ip?: string } = {},
): NextRequest {
  const headers: Record<string, string> = {
    host: "localhost:3000",
    "content-type": "application/json",
  };
  if (options.origin !== null) headers.origin = options.origin ?? ORIGIN;
  if (options.cookie) headers.cookie = options.cookie;
  if (options.ip) headers["x-real-ip"] = options.ip;
  return new NextRequest(`${ORIGIN}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function getRequest(path: string, cookie?: string): NextRequest {
  return new NextRequest(`${ORIGIN}${path}`, {
    headers: cookie ? { cookie } : {},
  });
}

function guestBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    body: "Здравствуйте",
    clientId: id("client"),
    guestName: "Гостья",
    contactEmail: "guest@example.com",
    ...overrides,
  };
}

function cookiePairFrom(response: Response): string {
  const setCookie = response.headers.get("set-cookie") ?? "";
  const value = setCookie.match(/km_support=([^;]+)/)?.[1] ?? "";
  return `km_support=${value}`;
}

async function startGuest(
  overrides: Record<string, unknown> = {},
  options: { ip?: string } = {},
): Promise<{ response: Response; cookie: string; data: CreatePayload }> {
  const response = await createConversation(
    postRequest("/api/support/conversations", guestBody(overrides), { ip: options.ip }),
  );
  expect(response.status).toBe(200);
  return {
    response,
    cookie: cookiePairFrom(response),
    data: (await response.json()) as CreatePayload,
  };
}

function postMessage(
  conversationId: string,
  body: unknown,
  options: { cookie?: string; ip?: string; origin?: string | null } = {},
): Promise<Response> {
  return addMessage(
    postRequest(`/api/support/conversations/${conversationId}/messages`, body, options),
    { params: Promise.resolve({ id: conversationId }) },
  );
}

async function sessionCookie(): Promise<{ cookie: string; userId: string }> {
  const email = id("support-api") + "@example.com";
  createdEmails.push(email);
  const signUp = await auth.api.signUpEmail({
    body: { email, password: "Support-Doll-2026", name: "Анна" },
  });
  await db.user.update({ where: { email }, data: { emailVerified: true } });
  const result = await auth.api.signInEmail({
    body: { email, password: "Support-Doll-2026" },
    returnHeaders: true,
  });
  return {
    cookie: result.headers.get("set-cookie")?.split(";")[0] ?? "",
    userId: signUp.user.id,
  };
}

describe("GET /api/support/availability", () => {
  it("отдаёт { enabled, available, scheduleText } без cookie и с no-store", async () => {
    const response = await getAvailability();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      enabled: true,
      available: true,
      scheduleText: SCHEDULE_TEXT,
    });
  });
});

describe("POST /api/support/conversations", () => {
  it("без Origin → 403 и запись не создаётся", async () => {
    const response = await createConversation(
      postRequest("/api/support/conversations", guestBody(), { origin: null }),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
    expect(await db.supportConversation.count()).toBe(0);
  });

  it("гость без имени или без контакта → 400", async () => {
    const noContact = await createConversation(
      postRequest("/api/support/conversations", {
        body: "Здравствуйте",
        clientId: id("client"),
        guestName: "Гостья",
      }),
    );
    expect(noContact.status).toBe(400);

    const noName = await createConversation(
      postRequest("/api/support/conversations", {
        body: "Здравствуйте",
        clientId: id("client"),
        contactEmail: "guest@example.com",
      }),
    );
    expect(noName.status).toBe(400);
    expect(await db.supportConversation.count()).toBe(0);
  });

  it("успешный guest → 200, cookie km_support HttpOnly SameSite=Lax; повтор с cookie возвращает тот же диалог", async () => {
    const created = await startGuest({ body: "Здравствуйте", sourcePage: "/product/barbie" });
    const setCookie = created.response.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/km_support=/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(created.response.headers.get("cache-control")).toBe("no-store");
    expect(created.cookie).not.toBe("km_support=");
    expect(created.data.conversation).toMatchObject({
      status: "open",
      orderNumber: null,
      closedAt: null,
    });
    expect(created.data.messages).toHaveLength(1);
    expect(created.data.messages[0]).toMatchObject({
      author: "customer",
      body: "Здравствуйте",
    });

    const repeat = await createConversation(
      postRequest(
        "/api/support/conversations",
        guestBody({ body: "Ещё вопрос", clientId: id("client") }),
        { cookie: created.cookie },
      ),
    );
    expect(repeat.status).toBe(200);
    const repeatData = (await repeat.json()) as CreatePayload;
    expect(repeatData.conversation.id).toBe(created.data.conversation.id);
    expect(repeatData.messages).toHaveLength(1);
    expect(await db.supportMessage.count()).toBe(1);
  });

  it("вошедший: свой заказ привязывается, чужой → 400, без orderId → 200", async () => {
    const first = await sessionCookie();
    const own = await createConversation(
      postRequest(
        "/api/support/conversations",
        { body: "Где мой заказ?", clientId: id("client"), orderId: "order-own" },
        { cookie: first.cookie },
      ),
    );
    expect(own.status).toBe(200);
    expect(own.headers.get("set-cookie")).toBeNull();
    const ownData = (await own.json()) as CreatePayload;
    expect(ownData.conversation.orderNumber).toBe("КМ-100001");
    const raw = await db.supportConversation.findUnique({
      where: { id: ownData.conversation.id },
    });
    expect(raw).toMatchObject({ userId: first.userId, orderId: "order-own" });

    const foreign = await createConversation(
      postRequest(
        "/api/support/conversations",
        { body: "Чужой заказ", clientId: id("client"), orderId: "order-other" },
        { cookie: first.cookie },
      ),
    );
    expect(foreign.status).toBe(400);
    expect(await db.supportConversation.count()).toBe(1);

    const second = await sessionCookie();
    const plain = await createConversation(
      postRequest(
        "/api/support/conversations",
        { body: "Общий вопрос", clientId: id("client") },
        { cookie: second.cookie },
      ),
    );
    expect(plain.status).toBe(200);
    const plainData = (await plain.json()) as CreatePayload;
    expect(plainData.conversation.orderNumber).toBeNull();
    expect(await db.supportConversation.count()).toBe(2);
  });

  it("orders HTTP 500 при выбранном заказе → 503 и запись не создаётся", async () => {
    const { cookie } = await sessionCookie();
    ordersHttpStatus = 500;
    const response = await createConversation(
      postRequest(
        "/api/support/conversations",
        { body: "Где мой заказ?", clientId: id("client"), orderId: "order-own" },
        { cookie },
      ),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
    expect(await db.supportConversation.count()).toBe(0);
  });

  it("гость с orderId → 400 и запись не создаётся", async () => {
    const response = await createConversation(
      postRequest("/api/support/conversations", guestBody({ orderId: "order-own" })),
    );
    expect(response.status).toBe(400);
    expect(await db.supportConversation.count()).toBe(0);
  });

  it("старт: 5 запросов с IP за 10 минут проходят, шестой → 429", async () => {
    const ip = "203.0.113.20";
    for (let index = 0; index < 5; index += 1) {
      await startGuest({}, { ip });
    }
    const sixth = await createConversation(
      postRequest("/api/support/conversations", guestBody(), { ip }),
    );
    expect(sixth.status).toBe(429);
    expect(await sixth.json()).toMatchObject({ error: expect.any(String) });
    expect(await db.supportConversation.count()).toBe(5);
  });
});

describe("GET /api/support/conversation", () => {
  it("гость без cookie → conversation: null, есть availability и viewer", async () => {
    const response = await getConversation(
      getRequest("/api/support/conversation"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const data = (await response.json()) as ConversationPayload;
    expect(data.viewer).toEqual({ kind: "guest" });
    expect(data.conversation).toBeNull();
    expect(data.messages).toEqual([]);
    expect(data.availability).toEqual({
      enabled: true,
      available: true,
      scheduleText: SCHEDULE_TEXT,
    });
  });

  it("с cookie видит свои сообщения, чужой токен не видит диалог", async () => {
    const created = await startGuest({ body: "Мой вопрос" });

    const own = await getConversation(
      getRequest("/api/support/conversation", created.cookie),
    );
    expect(own.status).toBe(200);
    const ownData = (await own.json()) as ConversationPayload;
    expect(ownData.viewer).toEqual({ kind: "guest" });
    expect(ownData.conversation?.id).toBe(created.data.conversation.id);
    expect(ownData.messages.map((message) => message.body)).toEqual(["Мой вопрос"]);

    const foreign = await getConversation(
      getRequest("/api/support/conversation", "km_support=foreign-token"),
    );
    expect(foreign.status).toBe(200);
    const foreignData = (await foreign.json()) as ConversationPayload;
    expect(foreignData.conversation).toBeNull();
    expect(foreignData.messages).toEqual([]);
  });
});

describe("POST /api/support/conversations/[id]/messages", () => {
  it("чужой и несуществующий id → 404", async () => {
    const owner = await startGuest({ body: "Вопрос владельца" });
    const foreign = await startGuest({ body: "Вопрос другого" });

    const foreignResponse = await postMessage(
      owner.data.conversation.id,
      { body: "Чужое сообщение", clientId: id("client") },
      { cookie: foreign.cookie },
    );
    expect(foreignResponse.status).toBe(404);
    expect(await foreignResponse.json()).toMatchObject({ error: expect.any(String) });

    const unknownResponse = await postMessage(
      "missing-conversation-id",
      { body: "В никуда", clientId: id("client") },
      { cookie: owner.cookie },
    );
    expect(unknownResponse.status).toBe(404);
    expect(await db.supportMessage.count()).toBe(2);
  });

  it("закрытый диалог → 409 и сообщение не создаётся", async () => {
    const created = await startGuest();
    await setSupportConversationStatus(created.data.conversation.id, "closed");
    const response = await postMessage(
      created.data.conversation.id,
      { body: "После закрытия", clientId: id("client") },
      { cookie: created.cookie },
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
    expect(await db.supportMessage.count()).toBe(1);
  });

  it("повторный clientId не создаёт дубль и возвращает то же сообщение", async () => {
    const created = await startGuest();
    const clientId = id("client");
    const first = await postMessage(
      created.data.conversation.id,
      { body: "Повторное сообщение", clientId },
      { cookie: created.cookie },
    );
    expect(first.status).toBe(200);
    const firstData = (await first.json()) as { message: SupportMessageView };
    expect(first.headers.get("cache-control")).toBe("no-store");

    const repeat = await postMessage(
      created.data.conversation.id,
      { body: "Повторное сообщение", clientId },
      { cookie: created.cookie },
    );
    expect(repeat.status).toBe(200);
    const repeatData = (await repeat.json()) as { message: SupportMessageView };
    expect(repeatData.message.id).toBe(firstData.message.id);
    expect(await db.supportMessage.count()).toBe(2);
  });

  it("после 15 сообщений с одного IP за минуту → 429", async () => {
    const created = await startGuest();
    const ip = "203.0.113.30";
    for (let index = 0; index < 15; index += 1) {
      const response = await postMessage(
        created.data.conversation.id,
        { body: `Сообщение ${index + 1}`, clientId: id("client") },
        { cookie: created.cookie, ip },
      );
      expect(response.status).toBe(200);
    }
    const limited = await postMessage(
      created.data.conversation.id,
      { body: "Шестнадцатое", clientId: id("client") },
      { cookie: created.cookie, ip },
    );
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ error: expect.any(String) });
    expect(await db.supportMessage.count()).toBe(16);
  });
});

describe("доступность чата для публичных маршрутов", () => {
  const cases = [
    { name: "чат выключен", enabled: false, available: false },
    { name: "вне расписания", enabled: true, available: false },
  ];

  for (const item of cases) {
    it(`${item.name}: оба публичных POST → 403 без записи, GET отдаёт историю`, async () => {
      const created = await startGuest({ body: "Вопрос до отключения" });
      availabilityState.enabled = item.enabled;
      availabilityState.available = item.available;

      const startAttempt = await createConversation(
        postRequest("/api/support/conversations", guestBody()),
      );
      expect(startAttempt.status).toBe(403);
      expect(await startAttempt.json()).toEqual({
        error: "Чат поддержки сейчас недоступен",
      });

      const messageAttempt = await postMessage(
        created.data.conversation.id,
        { body: "Сообщение после отключения", clientId: id("client") },
        { cookie: created.cookie },
      );
      expect(messageAttempt.status).toBe(403);
      expect(await messageAttempt.json()).toEqual({
        error: "Чат поддержки сейчас недоступен",
      });

      expect(await db.supportConversation.count()).toBe(1);
      expect(await db.supportMessage.count()).toBe(1);

      const history = await getConversation(
        getRequest("/api/support/conversation", created.cookie),
      );
      expect(history.status).toBe(200);
      const historyData = (await history.json()) as ConversationPayload;
      expect(historyData.conversation?.id).toBe(created.data.conversation.id);
      expect(historyData.messages.map((message) => message.body)).toEqual([
        "Вопрос до отключения",
      ]);
      expect(historyData.availability).toEqual({
        enabled: item.enabled,
        available: item.available,
        scheduleText: SCHEDULE_TEXT,
      });
    });
  }

  it("без TELEGRAM_SUPPORT_CHAT_ID сообщения создаются без сетевых вызовов", async () => {
    expect(process.env.TELEGRAM_SUPPORT_CHAT_ID).toBeUndefined();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const created = await startGuest({ body: "Первое сообщение" });
      const added = await postMessage(
        created.data.conversation.id,
        { body: "Второе сообщение", clientId: id("client") },
        { cookie: created.cookie },
      );
      expect(added.status).toBe(200);
      expect(await db.supportMessage.count()).toBe(2);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
