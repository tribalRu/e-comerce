import { describe, expect, it } from "vitest";
import {
  adminNewOrderMessage,
  formatRub,
  orderStatusMessage,
  parseTelegramCommand,
  sendTelegramMessage,
  telegramBotUsername,
  telegramConfigured,
} from "@/lib/telegram";

describe("telegram", () => {
  it("сумма в рублях с разделителями ru-RU", () => {
    // \s, а не точный код-поинт: NBSP/узкий NBSP зависит от версии ICU
    expect(formatRub(4990)).toMatch(/^4\s990\s₽$/u);
  });

  it("сообщение покупателю содержит номер, статус и сумму", () => {
    const text = orderStatusMessage({ number: "КМ-123456", total: 4990 }, "shipped");
    expect(text).toContain("КМ-123456");
    expect(text).toContain("Отправлен");
    expect(text).toContain(formatRub(4990));
  });

  it("сообщение админу о новом заказе: покупатель, телефон, доставка, позиции", () => {
    const text = adminNewOrderMessage({
      number: "КМ-123456",
      total: 4990,
      customerName: "Иван",
      phone: "+7 999 123-45-67",
      delivery: "pickup",
      itemsCount: 3,
    });
    expect(text).toContain("КМ-123456");
    expect(text).toContain("Иван");
    expect(text).toContain("+7 999 123-45-67");
    expect(text).toContain("самовывоз");
    expect(text).toContain("3");
  });

  it("разбор команд /start и /stop", () => {
    expect(parseTelegramCommand("/start abc123")).toEqual({ command: "start", token: "abc123" });
    expect(parseTelegramCommand("/start")).toEqual({ command: "start" });
    expect(parseTelegramCommand("/start@kukla_bot abc123")).toEqual({ command: "start", token: "abc123" });
    expect(parseTelegramCommand("/stop")).toEqual({ command: "stop" });
    expect(parseTelegramCommand("привет")).toEqual({ command: "unknown" });
    expect(parseTelegramCommand("")).toEqual({ command: "unknown" });
  });

  it("username бота нормализуется без @ и пробелов", () => {
    const previous = process.env.TELEGRAM_BOT_USERNAME;
    process.env.TELEGRAM_BOT_USERNAME = " @kukla_bot ";
    expect(telegramBotUsername()).toBe("kukla_bot");
    if (previous === undefined) delete process.env.TELEGRAM_BOT_USERNAME;
    else process.env.TELEGRAM_BOT_USERNAME = previous;
  });

  it("без токена бота отправка не выполняется", async () => {
    const previous = process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect(telegramConfigured()).toBe(false);
    await expect(sendTelegramMessage("1", "test")).resolves.toBe(false);
    if (previous !== undefined) process.env.TELEGRAM_BOT_TOKEN = previous;
  });
});
