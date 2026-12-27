import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  ADMIN_COOKIE,
  createAdminSessionToken,
  isLoginRateLimited,
  isSameOrigin,
  registerLoginFailure,
  requireAdmin,
  resetLoginFailures,
  verifyAdminPassword,
  verifyAdminSessionToken,
} from "@/lib/admin-auth";
import { POST as LOGIN } from "@/app/api/admin/login/route";
import { GET as SESSION } from "@/app/api/admin/session/route";
import { GET as ADMIN_ORDERS } from "@/app/api/admin/orders/route";
import { db } from "@/lib/db";

function request(
  path: string,
  options: { method?: string; cookie?: string; origin?: string; json?: unknown } = {},
): NextRequest {
  const headers = new Headers();
  headers.set("host", "127.0.0.1:3003");
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.origin) headers.set("origin", options.origin);
  if (options.json !== undefined) headers.set("content-type", "application/json");
  return new NextRequest(`http://127.0.0.1:3003${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.json !== undefined ? JSON.stringify(options.json) : undefined,
  });
}

beforeEach(async () => {
  await db.supplier.deleteMany();
  await db.purchaseOrder.deleteMany();
});

describe("токен администратора", () => {
  it("созданный токен проходит проверку, подменённый — нет", () => {
    const token = createAdminSessionToken();
    expect(token).toBeTruthy();
    expect(verifyAdminSessionToken(token as string)).toBe(true);
    expect(verifyAdminSessionToken(`${token}x`)).toBe(false);
    expect(verifyAdminSessionToken("no-dot")).toBe(false);
  });

  it("истёкший токен отклоняется", () => {
    const expired = createAdminSessionToken(Date.now() - 8 * 24 * 60 * 60 * 1000);
    expect(verifyAdminSessionToken(expired as string)).toBe(false);
  });

  it("пароль проверяется по хэшу", () => {
    expect(verifyAdminPassword("vitest-admin-password")).toBe(true);
    expect(verifyAdminPassword("wrong")).toBe(false);
  });
});

describe("CSRF и лимит входа", () => {
  it("Origin должен совпадать с Host", () => {
    expect(isSameOrigin(request("/api/admin/login", { origin: "http://127.0.0.1:3003", method: "POST" }))).toBe(true);
    expect(isSameOrigin(request("/api/admin/login", { origin: "http://evil.test", method: "POST" }))).toBe(false);
    expect(isSameOrigin(request("/api/admin/login", { method: "POST" }))).toBe(false);
  });

  it("5 неудач с одного IP → лимит, reset снимает", () => {
    const req = new NextRequest("http://127.0.0.1:3003/api/admin/login", {
      method: "POST",
      headers: { "x-real-ip": "203.0.113.9" },
    });
    for (let i = 0; i < 5; i += 1) {
      expect(isLoginRateLimited(req)).toBe(false);
      registerLoginFailure(req);
    }
    expect(isLoginRateLimited(req)).toBe(true);
    resetLoginFailures(req);
    expect(isLoginRateLimited(req)).toBe(false);
  });
});

describe("requireAdmin", () => {
  it("без cookie → 401, без Origin → 403, с cookie и Origin → null", () => {
    const noCookie = requireAdmin(
      request("/api/admin/orders", { method: "POST", origin: "http://127.0.0.1:3003", json: {} }),
    );
    expect(noCookie?.status).toBe(401);

    const noOrigin = requireAdmin(
      request("/api/admin/orders", {
        method: "POST",
        cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}`,
        json: {},
      }),
    );
    expect(noOrigin?.status).toBe(403);

    const ok = requireAdmin(
      request("/api/admin/orders", {
        method: "POST",
        origin: "http://127.0.0.1:3003",
        cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}`,
        json: {},
      }),
    );
    expect(ok).toBeNull();
  });
});

describe("админские роуты входа", () => {
  it("неверный пароль → 401, верный → 200 + cookie km_admin", async () => {
    const wrong = await LOGIN(
      request("/api/admin/login", {
        method: "POST",
        origin: "http://127.0.0.1:3003",
        json: { password: "wrong" },
      }),
    );
    expect(wrong.status).toBe(401);

    const ok = await LOGIN(
      request("/api/admin/login", {
        method: "POST",
        origin: "http://127.0.0.1:3003",
        json: { password: "vitest-admin-password" },
      }),
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toContain(`${ADMIN_COOKIE}=`);
  });

  it("session отвечает admin: false без cookie и true с cookie", async () => {
    const anonymous = await SESSION(request("/api/admin/session"));
    expect(await anonymous.json()).toEqual({ admin: false });

    const token = createAdminSessionToken() as string;
    const authenticated = await SESSION(
      request("/api/admin/session", { cookie: `${ADMIN_COOKIE}=${token}` }),
    );
    expect(await authenticated.json()).toEqual({ admin: true });
  });

  it("админский список заказов без cookie → 401", async () => {
    const denied = await ADMIN_ORDERS(request("/api/admin/orders"));
    expect(denied.status).toBe(401);

    const token = createAdminSessionToken() as string;
    const allowed = await ADMIN_ORDERS(
      request("/api/admin/orders", { cookie: `${ADMIN_COOKIE}=${token}` }),
    );
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toMatchObject({ orders: [] });
  });
});
