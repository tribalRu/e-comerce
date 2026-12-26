import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createTelegramForumTopic,
  formatRub,
  sendTelegramMessage,
} from "@/lib/telegram";
import {
  buildSupportMirrorPayload,
  supportAdminUrl,
  supportTopicName,
} from "@/lib/telegram-support";

function mockFetchJson(body: unknown, status = 200): void {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
}

function withEnv(name: string, value: string | undefined, fn: () => void): void {
  const previous = process.env[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
  try {
    fn();
  } finally {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("supportTopicName", () => {
  it("с заказом: номер и имя через среднюю точку", () => {
    expect(
      supportTopicName({ displayName: "Анна", orderNumber: "КМ-123456", id: "abc123" }),
    ).toBe("КМ-123456 · Анна");
  });

  it("без заказа: имя и короткий id", () => {
    expect(supportTopicName({ displayName: "Анна", orderNumber: null, id: "abc123" })).toBe(
      "Анна #abc123",
    );
  });

  it("пустое имя → Гость, переводы строк заменены пробелами", () => {
    expect(supportTopicName({ displayName: "  ", orderNumber: null, id: "abc123" })).toBe(
      "Гость #abc123",
    );
    expect(
      supportTopicName({ displayName: "Ан\nна", orderNumber: null, id: "abc123" }),
    ).toBe("Ан на #abc123");
  });

  it("длина не больше 128 символов", () => {
    const name = supportTopicName({
      displayName: "Очень длинное имя ".repeat(20),
      orderNumber: "КМ-123456",
      id: "abc123",
    });
    expect(name.length).toBeLessThanOrEqual(128);
    expect(name).toContain("КМ-123456 · ");
  });
});

describe("supportAdminUrl", () => {
  it("https-адрес сайта даёт ссылку на админку с якорем диалога", () => {
    withEnv("PUBLIC_SITE_URL", "https://shop.example", () => {
      expect(supportAdminUrl("c1")).toBe("https://shop.example/?admin=1#support-c1");
    });
  });

  it("http://localhost и невалидный адрес → null", () => {
    withEnv("PUBLIC_SITE_URL", "http://localhost:3000", () => {
      expect(supportAdminUrl("c1")).toBeNull();
    });
    withEnv("PUBLIC_SITE_URL", "не url", () => {
      expect(supportAdminUrl("c1")).toBeNull();
    });
  });

  it("пустой PUBLIC_SITE_URL → null", () => {
    withEnv("PUBLIC_SITE_URL", "", () => {
      withEnv("BETTER_AUTH_URL", undefined, () => {
        expect(supportAdminUrl("c1")).toBeNull();
      });
    });
  });
});

describe("buildSupportMirrorPayload", () => {
  const conversation = {
    id: "c1",
    guestName: "Анна",
    contactEmail: "anna@example.com",
    contactPhone: "+7 999 123-45-67",
  };
  const order = {
    id: "o1",
    number: "КМ-123456",
    status: "shipped",
    total: 4990,
    createdAt: "2026-01-01T00:00:00.000Z",
    items: [{ name: "Кукла Барби", quantity: 2 }],
    address: "ул. Примерная, 1",
    phone: "+7 999 123-45-67",
    email: "anna@example.com",
  };

  it("первое сообщение покупателя с заказом: шапка заказа и текст, без лишних данных", () => {
    const payload = buildSupportMirrorPayload({
      conversation,
      message: { author: "customer", body: "Здравствуйте, где мой заказ?" },
      order,
      first: true,
      adminUrl: "https://shop.example/?admin=1#support-c1",
    });
    expect(payload).not.toBeNull();
    expect(payload?.text).toBe(
      [
        "Заказ КМ-123456",
        "Статус: Отправлен",
        `Сумма: ${formatRub(4990)}`,
        "",
        "Покупатель: Здравствуйте, где мой заказ?",
      ].join("\n"),
    );
    for (const secret of [
      "Кукла Барби",
      "ул. Примерная",
      "+7 999 123-45-67",
      "anna@example.com",
    ]) {
      expect(payload?.text).not.toContain(secret);
    }
  });

  it("без заказа — только префикс покупателя", () => {
    const payload = buildSupportMirrorPayload({
      conversation,
      message: { author: "customer", body: "Привет" },
      order: null,
      first: true,
      adminUrl: null,
    });
    expect(payload).toEqual({ text: "Покупатель: Привет" });
  });

  it("последующее сообщение покупателя без шапки заказа", () => {
    const payload = buildSupportMirrorPayload({
      conversation,
      message: { author: "customer", body: "Ещё вопрос" },
      order,
      first: false,
      adminUrl: null,
    });
    expect(payload?.text).toBe("Покупатель: Ещё вопрос");
  });

  it("ответ оператора начинается с Оператор: и без кнопки", () => {
    const payload = buildSupportMirrorPayload({
      conversation,
      message: { author: "admin", body: "Заказ уже в пути" },
      order,
      first: false,
      adminUrl: "https://shop.example/?admin=1#support-c1",
    });
    expect(payload?.text).toBe("Оператор: Заказ уже в пути");
    expect(payload?.button).toBeUndefined();
  });

  it("сообщение с source telegram не зеркалируется", () => {
    const payload = buildSupportMirrorPayload({
      conversation,
      message: { author: "admin", body: "Из телеграма", source: "telegram" },
      order,
      first: false,
      adminUrl: null,
    });
    expect(payload).toBeNull();
  });

  it("длинный текст обрезается до 4000 символов с многоточием", () => {
    const body = "а".repeat(5000);
    const payload = buildSupportMirrorPayload({
      conversation,
      message: { author: "customer", body },
      order: null,
      first: false,
      adminUrl: null,
    });
    expect(payload?.text.endsWith("…")).toBe(true);
    expect(payload?.text.length).toBeLessThanOrEqual(4000);
  });

  it("кнопка «Открыть в поддержке» у покупателя при adminUrl", () => {
    const url = "https://shop.example/?admin=1#support-c1";
    const payload = buildSupportMirrorPayload({
      conversation,
      message: { author: "customer", body: "Привет" },
      order: null,
      first: false,
      adminUrl: url,
    });
    expect(payload?.button).toEqual({ text: "Открыть в поддержке", url });
  });

  it("без adminUrl кнопки нет", () => {
    const payload = buildSupportMirrorPayload({
      conversation,
      message: { author: "customer", body: "Привет" },
      order: null,
      first: false,
      adminUrl: null,
    });
    expect(payload?.button).toBeUndefined();
  });
});

describe("Telegram Bot API расширения", () => {
  it("sendTelegramMessage передаёт threadId и inline-кнопку, режет текст", async () => {
    const previous = process.env.TELEGRAM_BOT_TOKEN;
    process.env.TELEGRAM_BOT_TOKEN = "test-token";
    try {
      mockFetchJson({ ok: true, result: { message_id: 1 } });
      const ok = await sendTelegramMessage("chat-1", "б".repeat(4100), {
        threadId: 42,
        button: { text: "Открыть в поддержке", url: "https://shop.example/?admin=1#support-c1" },
      });
      expect(ok).toBe(true);
      const fetchMock = vi.mocked(globalThis.fetch);
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toContain("/bottest-token/sendMessage");
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body.chat_id).toBe("chat-1");
      expect(body.message_thread_id).toBe(42);
      expect(body.reply_markup).toEqual({
        inline_keyboard: [
          [{ text: "Открыть в поддержке", url: "https://shop.example/?admin=1#support-c1" }],
        ],
      });
      expect((body.text as string).length).toBeLessThanOrEqual(4000);
      expect((body.text as string).endsWith("…")).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
      else process.env.TELEGRAM_BOT_TOKEN = previous;
    }
  });

  it("sendTelegramMessage без опций шлёт прежний payload", async () => {
    const previous = process.env.TELEGRAM_BOT_TOKEN;
    process.env.TELEGRAM_BOT_TOKEN = "test-token";
    try {
      mockFetchJson({ ok: true });
      await expect(sendTelegramMessage("chat-1", "Привет")).resolves.toBe(true);
      const fetchMock = vi.mocked(globalThis.fetch);
      const [, init] = fetchMock.mock.calls[0] ?? [];
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body).toEqual({ chat_id: "chat-1", text: "Привет", disable_web_page_preview: true });
    } finally {
      if (previous === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
      else process.env.TELEGRAM_BOT_TOKEN = previous;
    }
  });

  it("createTelegramForumTopic возвращает message_thread_id", async () => {
    const previous = process.env.TELEGRAM_BOT_TOKEN;
    process.env.TELEGRAM_BOT_TOKEN = "test-token";
    try {
      mockFetchJson({ ok: true, result: { message_thread_id: 7, name: "Тема" } });
      await expect(createTelegramForumTopic("-100123", "Тема")).resolves.toEqual({ threadId: 7 });
      const fetchMock = vi.mocked(globalThis.fetch);
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toContain("/bottest-token/createForumTopic");
      expect(JSON.parse(String(init?.body))).toEqual({ chat_id: "-100123", name: "Тема" });
    } finally {
      if (previous === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
      else process.env.TELEGRAM_BOT_TOKEN = previous;
    }
  });

  it("createTelegramForumTopic при ошибке API → null и console.error", async () => {
    const previous = process.env.TELEGRAM_BOT_TOKEN;
    process.env.TELEGRAM_BOT_TOKEN = "test-token";
    try {
      mockFetchJson({ ok: false, description: "chat not found" }, 400);
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      await expect(createTelegramForumTopic("-100123", "Тема")).resolves.toBeNull();
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
      else process.env.TELEGRAM_BOT_TOKEN = previous;
    }
  });
});
