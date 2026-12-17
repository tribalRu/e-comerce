// Привязка Telegram-чата к аккаунту сайта и отписка.
//
// Один чат = один аккаунт (User.telegramChatId @unique): при повторной
// привязке из другого аккаунта старая привязка снимается в той же транзакции.
// Чат принадлежит тому, кто нажал Start, поэтому «перепривязка» легитимна.
//
// Импорт базы относительный (./db): этим модулем пользуется и бот
// (scripts/telegram-bot.ts) под bun, где импорт из src надёжнее без alias.

import { db } from "./db";

export type LinkTelegramResult = "linked" | "expired";

/** Привязать чат по одноразовому токену из ЛК. Токен живёт 15 минут. */
export async function linkTelegramChat(input: {
  token: string;
  chatId: string;
  username: string;
}): Promise<LinkTelegramResult> {
  const user = await db.user.findFirst({
    where: { telegramLinkToken: input.token },
    select: { id: true, telegramLinkExpiresAt: true },
  });
  if (!user) return "expired";
  // Просроченный токен больше не нужен: чистим, чтобы не висел в БД
  if (!user.telegramLinkExpiresAt || user.telegramLinkExpiresAt <= new Date()) {
    await db.user.update({
      where: { id: user.id },
      data: { telegramLinkToken: "", telegramLinkExpiresAt: null },
    });
    return "expired";
  }

  await db.$transaction([
    db.user.updateMany({
      where: { telegramChatId: input.chatId, NOT: { id: user.id } },
      data: { telegramChatId: null, telegramUsername: "", telegramNotifications: false },
    }),
    db.user.update({
      where: { id: user.id },
      data: {
        telegramChatId: input.chatId,
        telegramUsername: input.username,
        telegramNotifications: true,
        telegramLinkToken: "",
        telegramLinkExpiresAt: null,
      },
    }),
  ]);
  return "linked";
}

/** /stop: выключить уведомления чата; привязка остаётся. Возвращает число аккаунтов. */
export async function unsubscribeTelegramChat(chatId: string): Promise<number> {
  const result = await db.user.updateMany({
    where: { telegramChatId: chatId },
    data: { telegramNotifications: false },
  });
  return result.count;
}
