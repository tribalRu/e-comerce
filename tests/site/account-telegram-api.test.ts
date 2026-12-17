import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { DELETE, GET, PATCH, POST } from "@/app/api/account/telegram/route";

// Сессия Better Auth: вход через настоящую библиотеку, куки берём из Set-Cookie.
async function createSession(): Promise<{ cookie: string; userId: string }> {
  const email = `tg-api-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const password = "Spike-Doll-2026";
  const signUp = await auth.api.signUpEmail({ body: { email, password, name: "Тест" } });
  await db.user.update({ where: { email }, data: { emailVerified: true } });
  const response = await auth.api.signInEmail({
    body: { email, password },
    asResponse: true,
  });
  const cookie = response.headers
    .getSetCookie()
    .map((header) => header.split(";")[0])
    .join("; ");
  return { cookie, userId: signUp.user.id };
}

function request(
  path: string,
  init: { method?: string; cookie?: string; body?: unknown } = {},
): NextRequest {
  const headers: Record<string, string> = {};
  if (init.cookie) headers.cookie = init.cookie;
  if (init.body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`http://localhost:3000${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

describe("/api/account/telegram", () => {
  it("без сессии → 401", async () => {
    expect((await GET(request("/api/account/telegram"))).status).toBe(401);
  });

  it("GET: начальное состояние — не привязан", async () => {
    const { cookie } = await createSession();
    const response = await GET(request("/api/account/telegram", { cookie }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      linked: false,
      username: "",
      notifications: false,
    });
  });

  it("POST: без username бота → 503, с ним → ссылка и токен в БД", async () => {
    const { cookie, userId } = await createSession();
    const previous = process.env.TELEGRAM_BOT_USERNAME;
    delete process.env.TELEGRAM_BOT_USERNAME;
    expect((await POST(request("/api/account/telegram", { method: "POST", cookie }))).status).toBe(503);

    process.env.TELEGRAM_BOT_USERNAME = "@kukla_bot";
    const response = await POST(request("/api/account/telegram", { method: "POST", cookie }));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { url: string };
    expect(body.url).toMatch(/^https:\/\/t\.me\/kukla_bot\?start=/u);
    const user = await db.user.findUnique({ where: { id: userId } });
    expect(user?.telegramLinkToken).not.toBe("");
    expect(user?.telegramLinkExpiresAt).toBeInstanceOf(Date);

    if (previous === undefined) delete process.env.TELEGRAM_BOT_USERNAME;
    else process.env.TELEGRAM_BOT_USERNAME = previous;
  });

  it("PATCH: без привязки → 400, с привязкой → сохраняет, мусор → 400", async () => {
    const { cookie, userId } = await createSession();
    expect(
      (await PATCH(request("/api/account/telegram", { method: "PATCH", cookie, body: { notifications: true } })))
        .status,
    ).toBe(400);

    await db.user.update({ where: { id: userId }, data: { telegramChatId: "chat-api" } });
    const response = await PATCH(
      request("/api/account/telegram", { method: "PATCH", cookie, body: { notifications: true } }),
    );
    expect(response.status).toBe(200);
    expect((await db.user.findUnique({ where: { id: userId } }))?.telegramNotifications).toBe(true);

    const bad = await PATCH(
      request("/api/account/telegram", { method: "PATCH", cookie, body: { notifications: "yes" } }),
    );
    expect(bad.status).toBe(400);
  });

  it("DELETE очищает привязку", async () => {
    const { cookie, userId } = await createSession();
    await db.user.update({
      where: { id: userId },
      data: {
        telegramChatId: "chat-del",
        telegramUsername: "buyer",
        telegramNotifications: true,
        telegramLinkToken: "token-del",
        telegramLinkExpiresAt: new Date(Date.now() + 60_000),
      },
    });
    expect((await DELETE(request("/api/account/telegram", { method: "DELETE", cookie }))).status).toBe(200);
    const user = await db.user.findUnique({ where: { id: userId } });
    expect(user?.telegramChatId).toBeNull();
    expect(user?.telegramUsername).toBe("");
    expect(user?.telegramNotifications).toBe(false);
    expect(user?.telegramLinkToken).toBe("");
    expect(user?.telegramLinkExpiresAt).toBeNull();
  });
});
