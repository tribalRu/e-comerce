// Админский API поддержки: настройки доступности, список и детали диалогов,
// отметка прочитанным, ответ администратора и смена статуса.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { db } from "@/lib/db";
import {
  defaultSupportSchedule,
  saveSupportSettings,
  type SupportSchedule,
} from "@/lib/support/availability";
import { resetSupportRateLimits } from "@/lib/support/rate-limit";
import {
  createConversationWithMessage,
  setSupportConversationStatus,
  type SupportConversationDetailView,
  type SupportMessageView,
} from "@/lib/support/store";
import { GET as getSettings, PATCH as patchSettings } from "@/app/api/admin/support/settings/route";
import { GET as listConversations } from "@/app/api/admin/support/conversations/route";
import {
  GET as getDetail,
  PATCH as patchConversationStatus,
} from "@/app/api/admin/support/conversations/[id]/route";
import { POST as markRead } from "@/app/api/admin/support/conversations/[id]/read/route";
import { POST as postAdminMessage } from "@/app/api/admin/support/conversations/[id]/messages/route";
import { GET as getAvailability } from "@/app/api/support/availability/route";
import { POST as postCustomerMessage } from "@/app/api/support/conversations/[id]/messages/route";
import { POST as createPublicConversation } from "@/app/api/support/conversations/route";
import { startFakeOrders, type FakeOrders } from "./helpers/fake-orders";

const ORIGIN = "http://localhost:3000";
const MONDAY_10_MSK = new Date("2026-12-28T07:00:00Z");

const mirrorState = vi.hoisted(() => ({ calls: [] as Array<[string, string]> }));

vi.mock("@/lib/telegram-support", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/telegram-support")>();
  return {
    ...actual,
    mirrorSupportMessage: vi.fn(async (conversationId: string, messageId: string) => {
      mirrorState.calls.push([conversationId, messageId]);
      return false;
    }),
  };
});

interface SettingsPayload {
  enabled: boolean;
  available: boolean;
  scheduleText: string;
  schedule: SupportSchedule;
}

interface DetailPayload {
  conversation: SupportConversationDetailView;
  messages: SupportMessageView[];
  order: {
    id: string;
    number: string;
    status: string;
    total: number;
    createdAt: string;
    items: { name: string; quantity: number }[];
  } | null;
  orderUnavailable: boolean;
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

function id(prefix: string): string {
  sequence += 1;
  return `${prefix}-${Date.now()}-${sequence}`;
}

function allDaySchedule(): SupportSchedule {
  const schedule = defaultSupportSchedule();
  for (const day of Object.values(schedule.days)) {
    day.enabled = true;
    day.start = "00:00";
    day.end = "23:59";
  }
  return schedule;
}

async function enableChatAllDay(): Promise<void> {
  await saveSupportSettings({ enabled: true, schedule: allDaySchedule() });
}

function adminRequest(
  requestPath: string,
  method: string,
  options: {
    cookie?: boolean;
    origin?: string | null;
    body?: unknown;
  } = {},
): NextRequest {
  const headers: Record<string, string> = { host: "localhost:3000" };
  if (options.cookie !== false) {
    headers.cookie = `${ADMIN_COOKIE}=${createAdminSessionToken() ?? ""}`;
  }
  if (options.origin !== null) headers.origin = options.origin ?? ORIGIN;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`${ORIGIN}${requestPath}`, {
    method,
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
}

async function seedConversation(options: {
  body?: string;
  status?: "open" | "closed";
  order?: { id: string; number: string } | null;
  userId?: string | null;
} = {}): Promise<{ id: string; token: string }> {
  const token = id("guest-token");
  const result = await createConversationWithMessage({
    viewer: options.userId
      ? {
          kind: "user",
          userId: options.userId,
          name: "Анна",
          email: "anna@example.com",
          phone: "+79990001122",
        }
      : { kind: "guest", token },
    order: options.order ?? null,
    body: options.body ?? "Здравствуйте",
    clientId: id("client"),
  });
  if (options.status === "closed") {
    await setSupportConversationStatus(result.conversation.id, "closed");
  }
  return { id: result.conversation.id, token };
}

function paramsOf(conversationId: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id: conversationId }) };
}

function jsonRequest(
  path: string,
  method: string,
  body: unknown,
  options: {
    cookie?: boolean;
    origin?: string | null;
    extraHeaders?: Record<string, string>;
  } = {},
): NextRequest {
  const headers: Record<string, string> = {
    host: "localhost:3000",
    "content-type": "application/json",
  };
  if (options.cookie !== false) {
    headers.cookie = `${ADMIN_COOKIE}=${createAdminSessionToken() ?? ""}`;
  }
  if (options.origin !== null) headers.origin = options.origin ?? ORIGIN;
  Object.assign(headers, options.extraHeaders);
  return new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers,
    body: JSON.stringify(body),
  });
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
  await db.user.create({
    data: { id: "buyer-1", name: "Анна", email: "buyer-1@example.com" },
  });
});

afterAll(async () => {
  fake?.close();
  if (previousOrdersUrl === undefined) delete process.env.ORDERS_URL;
  else process.env.ORDERS_URL = previousOrdersUrl;
  if (previousTelegramChatId === undefined) delete process.env.TELEGRAM_SUPPORT_CHAT_ID;
  else process.env.TELEGRAM_SUPPORT_CHAT_ID = previousTelegramChatId;
  await db.supportMessage.deleteMany();
  await db.supportConversation.deleteMany();
  await db.siteSettings.deleteMany();
  await db.user.deleteMany({ where: { id: "buyer-1" } });
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(MONDAY_10_MSK);
  ordersHttpStatus = 200;
  mirrorState.calls.length = 0;
  resetSupportRateLimits();
  await db.supportMessage.deleteMany();
  await db.supportConversation.deleteMany();
  await db.siteSettings.deleteMany();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("авторизация и периметр админского API", () => {
  it("все GET без cookie km_admin → 401 и no-store", async () => {
    const { id: conversationId } = await seedConversation();
    const responses = [
      await getSettings(adminRequest("/api/admin/support/settings", "GET", { cookie: false })),
      await listConversations(
        adminRequest("/api/admin/support/conversations", "GET", { cookie: false }),
      ),
      await getDetail(
        adminRequest(`/api/admin/support/conversations/${conversationId}`, "GET", {
          cookie: false,
        }),
        paramsOf(conversationId),
      ),
    ];
    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toMatchObject({ error: expect.any(String) });
    }
  });

  it("мутации без cookie → 401, с чужим Origin → 403", async () => {
    const { id: conversationId } = await seedConversation();
    const cases: Array<() => Promise<Response>> = [
      () =>
        patchSettings(
          adminRequest("/api/admin/support/settings", "PATCH", {
            cookie: false,
            body: { enabled: true, schedule: allDaySchedule() },
          }),
        ),
      () =>
        patchConversationStatus(
          adminRequest(`/api/admin/support/conversations/${conversationId}`, "PATCH", {
            cookie: false,
            body: { status: "closed" },
          }),
          paramsOf(conversationId),
        ),
      () =>
        markRead(
          adminRequest(`/api/admin/support/conversations/${conversationId}/read`, "POST", {
            cookie: false,
          }),
          paramsOf(conversationId),
        ),
      () =>
        postAdminMessage(
          adminRequest(`/api/admin/support/conversations/${conversationId}/messages`, "POST", {
            cookie: false,
            body: { body: "Ответ", clientId: id("client") },
          }),
          paramsOf(conversationId),
        ),
    ];
    for (const run of cases) {
      const noCookie = await run();
      expect(noCookie.status).toBe(401);
      expect(noCookie.headers.get("cache-control")).toBe("no-store");
    }

    const foreignOrigin = await patchSettings(
      adminRequest("/api/admin/support/settings", "PATCH", {
        origin: "http://evil.example",
        body: { enabled: true, schedule: allDaySchedule() },
      }),
    );
    expect(foreignOrigin.status).toBe(403);
    expect(foreignOrigin.headers.get("cache-control")).toBe("no-store");
    expect(await db.siteSettings.count()).toBe(0);

    const foreignOriginMessage = await postAdminMessage(
      adminRequest(`/api/admin/support/conversations/${conversationId}/messages`, "POST", {
        origin: "http://evil.example",
        body: { body: "Ответ", clientId: id("client") },
      }),
      paramsOf(conversationId),
    );
    expect(foreignOriginMessage.status).toBe(403);
    expect(await db.supportMessage.count()).toBe(1);
  });

  it("неверный status в query → 400", async () => {
    for (const status of ["bogus", "ALL", ""]) {
      const response = await listConversations(
        adminRequest(`/api/admin/support/conversations?status=${status}`, "GET"),
      );
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toMatchObject({ error: expect.any(String) });
    }
  });
});

describe("GET/PATCH /api/admin/support/settings", () => {
  it("GET при пустой SiteSettings возвращает выключенный чат и дефолтное расписание", async () => {
    const response = await getSettings(adminRequest("/api/admin/support/settings", "GET"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      enabled: false,
      available: false,
      schedule: defaultSupportSchedule(),
      scheduleText: "Пн–Пт 10:00–19:00, Сб–Вс выходной",
    });
  });

  it("PATCH включает чат на все сутки → публичный availability доступен; выключение снимает доступность", async () => {
    const schedule = allDaySchedule();
    const enabled = await patchSettings(
      jsonRequest("/api/admin/support/settings", "PATCH", { enabled: true, schedule }),
    );
    expect(enabled.status).toBe(200);
    expect(enabled.headers.get("cache-control")).toBe("no-store");
    expect(await enabled.json()).toEqual({
      enabled: true,
      available: true,
      schedule,
      scheduleText: "Пн–Вс 00:00–23:59",
    });

    const publicEnabled = await getAvailability();
    expect(publicEnabled.status).toBe(200);
    expect(await publicEnabled.json()).toEqual({
      enabled: true,
      available: true,
      scheduleText: "Пн–Вс 00:00–23:59",
    });

    const adminGet = await getSettings(adminRequest("/api/admin/support/settings", "GET"));
    expect(await adminGet.json()).toEqual({
      enabled: true,
      available: true,
      schedule,
      scheduleText: "Пн–Вс 00:00–23:59",
    });

    const disabled = await patchSettings(
      jsonRequest("/api/admin/support/settings", "PATCH", { enabled: false, schedule }),
    );
    expect(disabled.status).toBe(200);
    expect(await disabled.json()).toMatchObject({ enabled: false, available: false });

    const publicDisabled = await getAvailability();
    expect(await publicDisabled.json()).toEqual({
      enabled: false,
      available: false,
      scheduleText: "Пн–Вс 00:00–23:59",
    });
  });

  it("невалидные данные → 400 и настройки не меняются", async () => {
    const schedule = allDaySchedule();
    const reversed = allDaySchedule();
    reversed.days.mon = { enabled: true, start: "19:00", end: "10:00" };
    const badTime = allDaySchedule();
    badTime.days.mon = { enabled: true, start: "9:00", end: "19:00" };
    const missingDay = allDaySchedule() as unknown as Record<string, unknown>;
    delete (missingDay.days as Record<string, unknown>).sun;

    const invalidBodies: unknown[] = [
      { enabled: true, schedule: reversed },
      { enabled: true, schedule: badTime },
      { enabled: true, schedule: missingDay },
      { enabled: true, schedule: null },
      { enabled: "true", schedule },
      { enabled: true, schedule, extra: 1 },
      { enabled: true },
    ];
    for (const body of invalidBodies) {
      const response = await patchSettings(
        jsonRequest("/api/admin/support/settings", "PATCH", body),
      );
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toMatchObject({ error: expect.any(String) });
    }
    expect(await db.siteSettings.count()).toBe(0);
  });
});

describe("список и детали диалогов", () => {
  it("status по умолчанию open; adminUnread и lastMessage видны; closed и all фильтруют", async () => {
    const open = await seedConversation({ body: "Открытый вопрос" });
    const closed = await seedConversation({ body: "Закрытый вопрос", status: "closed" });

    const defaults = await listConversations(adminRequest("/api/admin/support/conversations", "GET"));
    expect(defaults.status).toBe(200);
    expect(defaults.headers.get("cache-control")).toBe("no-store");
    const openItems = ((await defaults.json()) as { items: SupportConversationDetailView[] }).items;
    expect(openItems.map((item) => item.id)).toEqual([open.id]);
    expect(openItems[0].adminUnread).toBe(1);
    expect(await db.supportConversation.update({
      where: { id: open.id },
      data: { adminUnread: 3 },
    })).toMatchObject({ adminUnread: 3 });
    const withUnread = await listConversations(
      adminRequest("/api/admin/support/conversations?status=open", "GET"),
    );
    expect(
      ((await withUnread.json()) as { items: { adminUnread: number }[] }).items[0].adminUnread,
    ).toBe(3);

    const closedItems = await listConversations(
      adminRequest("/api/admin/support/conversations?status=closed", "GET"),
    );
    expect(
      ((await closedItems.json()) as { items: { id: string }[] }).items.map((item) => item.id),
    ).toEqual([closed.id]);

    const allItems = await listConversations(
      adminRequest("/api/admin/support/conversations?status=all", "GET"),
    );
    expect(
      ((await allItems.json()) as { items: { id: string }[] }).items.map((item) => item.id).sort(),
    ).toEqual([open.id, closed.id].sort());
  });

  it("detail возвращает сообщения; POST read обнуляет adminUnread; несуществующий id → 404", async () => {
    const { id: conversationId } = await seedConversation({ body: "Первый вопрос" });
    const missing = "missing-conversation";
    const missingDetail = await getDetail(
      adminRequest(`/api/admin/support/conversations/${missing}`, "GET"),
      paramsOf(missing),
    );
    expect(missingDetail.status).toBe(404);

    const before = await getDetail(
      adminRequest(`/api/admin/support/conversations/${conversationId}`, "GET"),
      paramsOf(conversationId),
    );
    expect(before.status).toBe(200);
    expect(before.headers.get("cache-control")).toBe("no-store");
    const beforeData = (await before.json()) as DetailPayload;
    expect(beforeData.conversation.adminUnread).toBe(1);
    expect(beforeData.messages.map((message) => message.body)).toEqual(["Первый вопрос"]);
    expect(beforeData.order).toBeNull();
    expect(beforeData.orderUnavailable).toBe(false);

    const read = await markRead(
      adminRequest(`/api/admin/support/conversations/${conversationId}/read`, "POST"),
      paramsOf(conversationId),
    );
    expect(read.status).toBe(200);
    expect(read.headers.get("cache-control")).toBe("no-store");
    expect(await read.json()).toEqual({ ok: true });

    const after = await getDetail(
      adminRequest(`/api/admin/support/conversations/${conversationId}`, "GET"),
      paramsOf(conversationId),
    );
    expect(((await after.json()) as DetailPayload).conversation.adminUnread).toBe(0);

    const missingRead = await markRead(
      adminRequest(`/api/admin/support/conversations/${missing}/read`, "POST"),
      paramsOf(missing),
    );
    expect(missingRead.status).toBe(404);
  });
});

describe("ответ администратора и смена статуса", () => {
  it("создаёт сообщение author=admin, adminLabel=Поддержка, сбрасывает unread и зеркалит только новые", async () => {
    const { id: conversationId } = await seedConversation();
    const clientId = id("admin-client");
    const response = await postAdminMessage(
      jsonRequest(
        `/api/admin/support/conversations/${conversationId}/messages`,
        "POST",
        { body: "  Здравствуйте! Поможем  ", clientId },
      ),
      paramsOf(conversationId),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const data = (await response.json()) as { message: SupportMessageView };
    expect(data.message).toMatchObject({
      author: "admin",
      adminLabel: "Поддержка",
      body: "Здравствуйте! Поможем",
    });
    expect(mirrorState.calls).toEqual([[conversationId, data.message.id]]);

    const detail = await getDetail(
      adminRequest(`/api/admin/support/conversations/${conversationId}`, "GET"),
      paramsOf(conversationId),
    );
    expect(((await detail.json()) as DetailPayload).conversation.adminUnread).toBe(0);

    const repeat = await postAdminMessage(
      jsonRequest(
        `/api/admin/support/conversations/${conversationId}/messages`,
        "POST",
        { body: "Другой текст", clientId },
      ),
      paramsOf(conversationId),
    );
    expect(repeat.status).toBe(200);
    expect(((await repeat.json()) as { message: SupportMessageView }).message.id).toBe(
      data.message.id,
    );
    expect(await db.supportMessage.count()).toBe(2);
    expect(mirrorState.calls).toHaveLength(1);
  });

  it("невалидное тело → 400, закрытый диалог → 409, несуществующий → 404", async () => {
    const { id: conversationId } = await seedConversation();
    for (const body of [
      { body: "   ", clientId: id("client") },
      { body: "x".repeat(4001), clientId: id("client") },
      { body: "Ответ", clientId: "" },
      { body: "Ответ", clientId: "c".repeat(65) },
      { body: 123, clientId: "c1" },
    ]) {
      const invalid = await postAdminMessage(
        jsonRequest(
          `/api/admin/support/conversations/${conversationId}/messages`,
          "POST",
          body,
        ),
        paramsOf(conversationId),
      );
      expect(invalid.status).toBe(400);
    }

    const missing = await postAdminMessage(
      jsonRequest("/api/admin/support/conversations/missing/messages", "POST", {
        body: "Ответ",
        clientId: id("client"),
      }),
      paramsOf("missing"),
    );
    expect(missing.status).toBe(404);

    await setSupportConversationStatus(conversationId, "closed");
    const closed = await postAdminMessage(
      jsonRequest(
        `/api/admin/support/conversations/${conversationId}/messages`,
        "POST",
        { body: "После закрытия", clientId: id("client") },
      ),
      paramsOf(conversationId),
    );
    expect(closed.status).toBe(409);
    expect(await db.supportMessage.count()).toBe(1);
  });

  it("PATCH status закрывает (публичный POST → 409) и открывает; неверное тело → 400; id нет → 404", async () => {
    await enableChatAllDay();
    const guest = await createPublicConversation(
      jsonRequest("/api/support/conversations", "POST", {
        body: "Вопрос покупателя",
        clientId: id("client"),
        guestName: "Гостья",
        contactEmail: "guest@example.com",
      }),
    );
    expect(guest.status).toBe(200);
    const guestCookie = guest.headers.get("set-cookie")?.match(/km_support=([^;]+)/)?.[1] ?? "";
    const { conversation } = (await guest.json()) as { conversation: { id: string } };
    const conversationId = conversation.id;

    const invalid = await patchConversationStatus(
      jsonRequest(`/api/admin/support/conversations/${conversationId}`, "PATCH", {
        status: "pending",
      }),
      paramsOf(conversationId),
    );
    expect(invalid.status).toBe(400);

    const missing = await patchConversationStatus(
      jsonRequest("/api/admin/support/conversations/missing", "PATCH", { status: "closed" }),
      paramsOf("missing"),
    );
    expect(missing.status).toBe(404);

    const closed = await patchConversationStatus(
      jsonRequest(`/api/admin/support/conversations/${conversationId}`, "PATCH", {
        status: "closed",
      }),
      paramsOf(conversationId),
    );
    expect(closed.status).toBe(200);
    expect(closed.headers.get("cache-control")).toBe("no-store");
    expect(await closed.json()).toEqual({ ok: true });
    expect((await db.supportConversation.findUnique({ where: { id: conversationId } }))?.closedAt)
      .not.toBeNull();

    const publicAfterClose = await postCustomerMessage(
      jsonRequest(
        `/api/support/conversations/${conversationId}/messages`,
        "POST",
        { body: "После закрытия", clientId: id("client") },
        { extraHeaders: { cookie: `km_support=${guestCookie}` } },
      ),
      paramsOf(conversationId),
    );
    expect(publicAfterClose.status).toBe(409);

    const reopened = await patchConversationStatus(
      jsonRequest(`/api/admin/support/conversations/${conversationId}`, "PATCH", {
        status: "open",
      }),
      paramsOf(conversationId),
    );
    expect(reopened.status).toBe(200);
    expect((await db.supportConversation.findUnique({ where: { id: conversationId } }))?.closedAt)
      .toBeNull();

    const publicAfterOpen = await postCustomerMessage(
      jsonRequest(
        `/api/support/conversations/${conversationId}/messages`,
        "POST",
        { body: "После открытия", clientId: id("client") },
        { extraHeaders: { cookie: `km_support=${guestCookie}` } },
      ),
      paramsOf(conversationId),
    );
    expect(publicAfterOpen.status).toBe(200);
  });
});

describe("заказ в деталях диалога", () => {
  it("возвращает только безопасные поля заказа", async () => {
    const { id: conversationId } = await seedConversation({
      userId: "buyer-1",
      order: { id: "order-own", number: "КМ-100001" },
    });
    const response = await getDetail(
      adminRequest(`/api/admin/support/conversations/${conversationId}`, "GET"),
      paramsOf(conversationId),
    );
    expect(response.status).toBe(200);
    const data = (await response.json()) as DetailPayload;
    expect(data.orderUnavailable).toBe(false);
    expect(data.order).toEqual({
      id: "order-own",
      number: "КМ-100001",
      status: "shipped",
      total: 4990,
      createdAt: "2026-12-01T10:00:00.000Z",
      items: [{ name: "Кукла Барби", quantity: 2 }],
    });
    const raw = JSON.stringify(data.order);
    for (const secret of ["address", "phone", "email", "Секретная", "anna@example.com", "+79990001122"]) {
      expect(raw).not.toContain(secret);
    }
    expect(data.messages).toHaveLength(1);
  });

  it("заказ не найден → order: null, orderUnavailable: false", async () => {
    const { id: conversationId } = await seedConversation({
      userId: "buyer-1",
      order: { id: "order-missing", number: "КМ-000000" },
    });
    const response = await getDetail(
      adminRequest(`/api/admin/support/conversations/${conversationId}`, "GET"),
      paramsOf(conversationId),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      order: null,
      orderUnavailable: false,
    });
  });

  it("HTTP 500 от orders → 200, order: null, orderUnavailable: true, сообщения на месте", async () => {
    const { id: conversationId } = await seedConversation({
      userId: "buyer-1",
      order: { id: "order-own", number: "КМ-100001" },
    });
    ordersHttpStatus = 500;
    const response = await getDetail(
      adminRequest(`/api/admin/support/conversations/${conversationId}`, "GET"),
      paramsOf(conversationId),
    );
    expect(response.status).toBe(200);
    const data = (await response.json()) as DetailPayload;
    expect(data.order).toBeNull();
    expect(data.orderUnavailable).toBe(true);
    expect(data.messages.map((message) => message.body)).toEqual(["Здравствуйте"]);
  });
});
