import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { linkTelegramChat, unsubscribeTelegramChat } from "@/lib/telegram-link";

async function createUser(overrides: Record<string, unknown> = {}) {
  return db.user.create({
    data: {
      id: `tg-${Math.floor(Math.random() * 1e12)}`,
      name: "Тест",
      email: `tg-${Math.floor(Math.random() * 1e12)}@test.local`,
      emailVerified: true,
      ...overrides,
    },
  });
}

describe("telegram-link", () => {
  it("привязывает чат по токену и включает уведомления", async () => {
    const user = await createUser({
      telegramLinkToken: "token-a",
      telegramLinkExpiresAt: new Date(Date.now() + 60_000),
    });
    expect(await linkTelegramChat({ token: "token-a", chatId: "chat-1", username: "buyer" })).toBe("linked");
    const updated = await db.user.findUnique({ where: { id: user.id } });
    expect(updated?.telegramChatId).toBe("chat-1");
    expect(updated?.telegramNotifications).toBe(true);
    expect(updated?.telegramLinkToken).toBe("");
  });

  it("перепривязка того же чата снимает его со старого аккаунта", async () => {
    const oldUser = await createUser({
      telegramChatId: "chat-2",
      telegramUsername: "old",
      telegramNotifications: true,
    });
    const user = await createUser({
      telegramLinkToken: "token-b",
      telegramLinkExpiresAt: new Date(Date.now() + 60_000),
    });
    expect(await linkTelegramChat({ token: "token-b", chatId: "chat-2", username: "new" })).toBe("linked");
    const old = await db.user.findUnique({ where: { id: oldUser.id } });
    expect(old?.telegramChatId).toBeNull();
    expect(old?.telegramNotifications).toBe(false);
    expect((await db.user.findUnique({ where: { id: user.id } }))?.telegramChatId).toBe("chat-2");
  });

  it("просроченный токен → expired, токен очищается", async () => {
    await createUser({
      telegramLinkToken: "token-c",
      telegramLinkExpiresAt: new Date(Date.now() - 60_000),
    });
    expect(await linkTelegramChat({ token: "token-c", chatId: "chat-3", username: "" })).toBe("expired");
    expect(await db.user.findFirst({ where: { telegramChatId: "chat-3" } })).toBeNull();
    expect(await db.user.findFirst({ where: { telegramLinkToken: "token-c" } })).toBeNull();
  });

  it("/stop выключает уведомления, привязка остаётся", async () => {
    await createUser({ telegramChatId: "chat-4", telegramNotifications: true });
    expect(await unsubscribeTelegramChat("chat-4")).toBe(1);
    const user = await db.user.findFirst({ where: { telegramChatId: "chat-4" } });
    expect(user?.telegramNotifications).toBe(false);
  });
});
