import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { notifyCustomerOrderStatus } from "@/lib/telegram-notify";

async function createUser(overrides: Record<string, unknown> = {}) {
  return db.user.create({
    data: {
      id: `notify-${Math.floor(Math.random() * 1e12)}`,
      name: "Тест",
      email: `notify-${Math.floor(Math.random() * 1e12)}@test.local`,
      emailVerified: true,
      ...overrides,
    },
  });
}

describe("telegram-notify", () => {
  it("гостевой заказ → false без обращения к сети", async () => {
    await expect(
      notifyCustomerOrderStatus({ userId: null, number: "КМ-1", total: 100, items: [{ name: "Кукла", quantity: 1, image: "/images/a.webp" }] }, "new"),
    ).resolves.toBe(false);
  });

  it("привязан, но уведомления выключены → false", async () => {
    const user = await createUser({ telegramChatId: "chat-off", telegramNotifications: false });
    await expect(
      notifyCustomerOrderStatus({ userId: user.id, number: "КМ-1", total: 100, items: [{ name: "Кукла", quantity: 1, image: "/images/a.webp" }] }, "new"),
    ).resolves.toBe(false);
  });

  it("привязан и включено, но бот не настроен → false без сетевого вызова", async () => {
    // Сетевой guard тестов упал бы при реальном запросе к Telegram
    const previous = process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_BOT_TOKEN;
    const user = await createUser({ telegramChatId: "chat-on", telegramNotifications: true });
    await expect(
      notifyCustomerOrderStatus({ userId: user.id, number: "КМ-1", total: 100, items: [{ name: "Кукла", quantity: 1, image: "/images/a.webp" }] }, "new"),
    ).resolves.toBe(false);
    if (previous !== undefined) process.env.TELEGRAM_BOT_TOKEN = previous;
  });
});
