// /api/account/telegram — привязка Telegram в личном кабинете.
//
// GET    — состояние: { linked, username, notifications } (chatId наружу не отдаётся)
// POST   — одноразовая ссылка на бота: { url } (живёт 15 минут)
// PATCH  — { notifications: boolean }
// DELETE — отвязать
//
// Поля User.telegram* пишет только сервер: в additionalFields Better Auth их нет,
// через updateUser клиент их не изменить.

import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { telegramBotUsername } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const LINK_TTL_MS = 15 * 60 * 1000;
const NO_STORE = { "cache-control": "no-store" };
const TELEGRAM_SELECT = {
  telegramChatId: true,
  telegramUsername: true,
  telegramNotifications: true,
} as const;

async function currentUserId(request: NextRequest): Promise<string | null> {
  const session = await auth.api.getSession({ headers: request.headers });
  return session?.user.id ?? null;
}

function unauthorized(): NextResponse {
  return NextResponse.json({ error: "Требуется вход" }, { status: 401 });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const userId = await currentUserId(request);
  if (!userId) return unauthorized();
  const user = await db.user.findUnique({ where: { id: userId }, select: TELEGRAM_SELECT });
  if (!user) return unauthorized();
  return NextResponse.json(
    {
      linked: Boolean(user.telegramChatId),
      username: user.telegramUsername,
      notifications: user.telegramNotifications,
    },
    { headers: NO_STORE },
  );
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const userId = await currentUserId(request);
  if (!userId) return unauthorized();
  const botUsername = telegramBotUsername();
  if (!botUsername) {
    return NextResponse.json({ error: "Телеграм не настроен" }, { status: 503 });
  }
  const token = randomBytes(16).toString("base64url");
  await db.user.update({
    where: { id: userId },
    data: {
      telegramLinkToken: token,
      telegramLinkExpiresAt: new Date(Date.now() + LINK_TTL_MS),
    },
  });
  return NextResponse.json(
    { url: `https://t.me/${botUsername}?start=${token}` },
    { headers: NO_STORE },
  );
}

const patchSchema = z.object({ notifications: z.boolean() });

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const userId = await currentUserId(request);
  if (!userId) return unauthorized();
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Неверные данные" }, { status: 400 });
  }
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { telegramChatId: true },
  });
  if (!user?.telegramChatId) {
    return NextResponse.json({ error: "Сначала подключите Телеграм" }, { status: 400 });
  }
  await db.user.update({
    where: { id: userId },
    data: { telegramNotifications: parsed.data.notifications },
  });
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  const userId = await currentUserId(request);
  if (!userId) return unauthorized();
  await db.user.update({
    where: { id: userId },
    data: {
      telegramChatId: null,
      telegramUsername: "",
      telegramNotifications: false,
      telegramLinkToken: "",
      telegramLinkExpiresAt: null,
    },
  });
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
