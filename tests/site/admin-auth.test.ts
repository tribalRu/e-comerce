import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST as login } from "@/app/api/admin/login/route";
import { GET as session } from "@/app/api/admin/session/route";
import { POST as logout } from "@/app/api/admin/logout/route";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { ADMIN_EXTERNAL_ACCESS_ENV } from "@/lib/access-control";

/**
 * Админ-авторизация сайта: вход, статус сессии, выход.
 *
 * Проверяется то, что критично для безопасности: CSRF по Origin, лимит
 * неудачных попыток, httpOnly-cookie, закрытая админка при незаданном env.
 */

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { origin: ORIGIN, host: "localhost:3000" };

function loginRequest(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`${ORIGIN}/api/admin/login`, {
    method: "POST",
    headers: { ...ORIGIN_HEADERS, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

const originalPassword = process.env.ADMIN_PASSWORD;
const originalSecret = process.env.ADMIN_SESSION_SECRET;
const originalExternalAccess = process.env[ADMIN_EXTERNAL_ACCESS_ENV];

afterEach(() => {
  process.env.ADMIN_PASSWORD = originalPassword;
  process.env.ADMIN_SESSION_SECRET = originalSecret;
  if (originalExternalAccess === undefined) delete process.env[ADMIN_EXTERNAL_ACCESS_ENV];
  else process.env[ADMIN_EXTERNAL_ACCESS_ENV] = originalExternalAccess;
});

describe("POST /api/admin/login", () => {
  it("с неверным Origin → 403 (CSRF)", async () => {
    const response = await login(
      new NextRequest(`${ORIGIN}/api/admin/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "test-admin-password" }),
      }),
    );

    expect(response.status).toBe(403);
  });

  it("с чужим Origin → 403", async () => {
    const response = await login(
      loginRequest({ password: "test-admin-password" }, { origin: "http://evil.example" }),
    );

    expect(response.status).toBe(403);
  });

  it("с некорректным телом → 400", async () => {
    const response = await login(
      new NextRequest(`${ORIGIN}/api/admin/login`, {
        method: "POST",
        headers: ORIGIN_HEADERS,
        body: "не json",
      }),
    );

    expect(response.status).toBe(400);
  });

  it("с неверным паролем → 401", async () => {
    const response = await login(loginRequest({ password: "wrong-password" }));

    expect(response.status).toBe(401);
    const body: unknown = await response.json();
    expect(body).toEqual({ error: "Неверный пароль" });
  });

  it("без строки password → 401", async () => {
    const response = await login(loginRequest({ password: 42 }));

    expect(response.status).toBe(401);
  });

  it("если env не заданы → 401 (админка закрыта)", async () => {
    process.env.ADMIN_PASSWORD = "";
    process.env.ADMIN_SESSION_SECRET = "";

    const response = await login(loginRequest({ password: "test-admin-password" }));

    expect(response.status).toBe(401);
  });

  it("с верным паролем → 200 и httpOnly-cookie km_admin", async () => {
    const response = await login(loginRequest({ password: "test-admin-password" }));

    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(body).toEqual({ ok: true });

    const cookie = response.headers.get("set-cookie");
    expect(cookie).toContain(`${ADMIN_COOKIE}=`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=strict");
    expect(cookie).toContain("Path=/");
  });

  it("по HTTP cookie без Secure (браузер отбрасывает Secure поверх HTTP)", async () => {
    const response = await login(loginRequest({ password: "test-admin-password" }));

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).not.toContain("Secure");
  });

  it("по HTTPS (x-forwarded-proto) cookie с Secure", async () => {
    const response = await login(
      loginRequest({ password: "test-admin-password" }, { "x-forwarded-proto": "https" }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("Secure");
  });

  it("выдаёт cookie, которую принимает проверка сессии", async () => {
    const response = await login(loginRequest({ password: "test-admin-password" }));
    const cookie = response.headers.get("set-cookie");
    const value = cookie?.split(";")[0] ?? "";

    const status = await session(
      new NextRequest(`${ORIGIN}/api/admin/session`, { headers: { cookie: value } }),
    );

    expect(status.status).toBe(200);
    const body: unknown = await status.json();
    expect(body).toEqual({ admin: true });
  });

  it("после 5 неудачных попыток → 429 (лимит на IP)", async () => {
    // IP из LAN: публичные адреса не доходят до входа (404 на периметре).
    const ip = "192.168.1.15";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await login(
        loginRequest({ password: "wrong-password" }, { "x-forwarded-for": ip }),
      );
      expect(response.status).toBe(401);
    }

    const blocked = await login(
      loginRequest({ password: "test-admin-password" }, { "x-forwarded-for": ip }),
    );

    expect(blocked.status).toBe(429);
  });

  it("лимит не обходится подменой CF-Connecting-IP", async () => {
    // Ключ лимита — адрес ближайшего прокси (X-Real-IP), а не заголовок,
    // который клиент подставляет сам.
    process.env[ADMIN_EXTERNAL_ACCESS_ENV] = "allow";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await login(
        loginRequest(
          { password: "wrong-password" },
          { "cf-connecting-ip": `203.0.113.${attempt + 1}`, "x-real-ip": "198.51.100.5" },
        ),
      );
      expect(response.status).toBe(401);
    }

    const blocked = await login(
      loginRequest(
        { password: "test-admin-password" },
        { "cf-connecting-ip": "203.0.113.99", "x-real-ip": "198.51.100.5" },
      ),
    );

    expect(blocked.status).toBe(429);
  });
});

describe("GET /api/admin/session", () => {
  it("без cookie → admin: false", async () => {
    const response = await session(new NextRequest(`${ORIGIN}/api/admin/session`));

    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(body).toEqual({ admin: false });
  });

  it("с подделанной cookie → admin: false", async () => {
    const response = await session(
      new NextRequest(`${ORIGIN}/api/admin/session`, {
        headers: { cookie: `${ADMIN_COOKIE}=payload.signature` },
      }),
    );

    const body: unknown = await response.json();
    expect(body).toEqual({ admin: false });
  });

  it("с валидной cookie → admin: true", async () => {
    const token = createAdminSessionToken();
    expect(token).toBeTypeOf("string");

    const response = await session(
      new NextRequest(`${ORIGIN}/api/admin/session`, {
        headers: { cookie: `${ADMIN_COOKIE}=${token}` },
      }),
    );

    const body: unknown = await response.json();
    expect(body).toEqual({ admin: true });
  });
});

describe("POST /api/admin/logout", () => {
  it("с неверным Origin → 403", async () => {
    const response = await logout(
      new NextRequest(`${ORIGIN}/api/admin/logout`, {
        method: "POST",
        headers: { origin: "http://evil.example", host: "localhost:3000" },
      }),
    );

    expect(response.status).toBe(403);
  });

  it("с публичного периметра → 404 (наружу админки нет)", async () => {
    const response = await logout(
      new NextRequest(`${ORIGIN}/api/admin/logout`, {
        method: "POST",
        headers: { ...ORIGIN_HEADERS, "cf-connecting-ip": "203.0.113.10" },
      }),
    );

    expect(response.status).toBe(404);
  });

  it("очищает cookie km_admin", async () => {
    const response = await logout(
      new NextRequest(`${ORIGIN}/api/admin/logout`, {
        method: "POST",
        headers: ORIGIN_HEADERS,
      }),
    );

    expect(response.status).toBe(200);
    const cookie = response.headers.get("set-cookie");
    expect(cookie).toContain(`${ADMIN_COOKIE}=`);
    expect(cookie).toContain("Max-Age=0");
  });
});
