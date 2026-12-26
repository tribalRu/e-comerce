// Telegram-бот магазина: long polling getUpdates.
//
// Запуск: bun run telegram:bot (в production - systemd-юнит).
// Команды:
//   /start <token> - привязка Telegram к аккаунту сайта (токен выдаётся в ЛК);
//   /start         - приветствие и chat id (владелец кладёт его в TELEGRAM_ADMIN_CHAT_ID);
//   /stop          - выключить уведомления о заказах.
//
// Импорты только относительные: под bun это надёжнее, чем alias @/ из tsconfig.

import { linkTelegramChat, unsubscribeTelegramChat } from "../src/lib/telegram-link";
import { parseTelegramCommand, sendTelegramMessage } from "../src/lib/telegram";
import { receiveTelegramAdminMessage } from "../src/lib/telegram-support";

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error("TELEGRAM_BOT_TOKEN не задан: заполните .env (токен от @BotFather)");
  process.exit(1);
}

const SITE_URL = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
const POLL_TIMEOUT_SECONDS = 30;
const ERROR_PAUSE_MS = 3000;

interface TelegramMessage {
  message_id: number;
  chat: { id: number; type: string };
  message_thread_id?: number;
  from?: { username?: string; is_bot?: boolean };
  text?: string;
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
}

let offset = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getUpdates(): Promise<TelegramUpdate[] | null> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        offset,
        timeout: POLL_TIMEOUT_SECONDS,
        allowed_updates: ["message"],
      }),
    });
    const data = (await response.json()) as {
      ok: boolean;
      result?: TelegramUpdate[];
      description?: string;
    };
    if (!data.ok || !data.result) {
      console.error("getUpdates:", data.description ?? `HTTP ${response.status}`);
      return null;
    }
    return data.result;
  } catch (error) {
    console.error("getUpdates:", error);
    return null;
  }
}

async function handleSupportMessage(message: TelegramMessage, chatId: string): Promise<void> {
  if (message.from?.is_bot) return;
  const threadId = message.message_thread_id;
  if (!message.text || threadId === undefined) return;
  const result = await receiveTelegramAdminMessage({
    chatId,
    threadId,
    messageId: message.message_id,
    text: message.text,
    username: message.from?.username,
  });
  if (result === "closed") {
    await sendTelegramMessage(chatId, "Диалог закрыт — откройте его в админке.", {
      threadId,
    });
  }
}

async function handleMessage(message: TelegramMessage): Promise<void> {
  const chatId = String(message.chat.id);
  const supportChatId = process.env.TELEGRAM_SUPPORT_CHAT_ID?.trim();
  if (supportChatId && chatId === supportChatId) {
    await handleSupportMessage(message, chatId);
    return;
  }

  const command = parseTelegramCommand(message.text ?? "");

  if (command.command === "start") {
    if (!command.token) {
      await sendTelegramMessage(
        chatId,
        `Магазин КуклаМаркет: ${SITE_URL}\nВаш chat id: ${chatId}`,
      );
      return;
    }
    const result = await linkTelegramChat({
      token: command.token,
      chatId,
      username: message.from?.username ?? "",
    });
    await sendTelegramMessage(
      chatId,
      result === "linked"
        ? "Готово ✅ Уведомления о заказах включены. Отключить: /stop"
        : "Ссылка устарела — создайте новую в личном кабинете.",
    );
    return;
  }

  if (command.command === "stop") {
    await unsubscribeTelegramChat(chatId);
    await sendTelegramMessage(
      chatId,
      "Уведомления выключены. Включить снова: /start или в личном кабинете.",
    );
    return;
  }

  await sendTelegramMessage(chatId, "Команды: /start — подключить уведомления, /stop — отключить.");
}

async function main(): Promise<void> {
  console.log("Telegram-бот запущен (long polling). Ctrl+C — остановить.");
  process.on("SIGINT", () => process.exit(0));
  for (;;) {
    const updates = await getUpdates();
    if (updates === null) {
      await sleep(ERROR_PAUSE_MS);
      continue;
    }
    for (const update of updates) {
      offset = update.update_id + 1;
      if (!update.message) continue;
      await handleMessage(update.message).catch((error) =>
        console.error("handleMessage:", error),
      );
    }
  }
}

void main();
