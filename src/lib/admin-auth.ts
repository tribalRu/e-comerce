// Авторизация администратора — подписанная httpOnly-cookie без внешних зависимостей.
//
// Переменные окружения (обязательны, иначе админка полностью закрыта):
//   ADMIN_PASSWORD       — пароль для входа;
//   ADMIN_SESSION_SECRET — секрет HMAC, минимум 32 символа.
//
// Cookie km_admin: httpOnly, sameSite=strict, secure в production, path=/, 7 дней.
// Значение — base64url(JSON {"v":1,"exp":<unix>}) + "." + base64url(HMAC-SHA256).
// Тот же формат и секрет можно проверять в mini-services/importer: cookie не
// привязана к порту, поэтому km_admin с localhost:3000 придёт и на localhost:3001.

import { createHash, createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { isAdminAllowed, nearestProxyIp, publicEdgeNotFound } from "@/lib/access-control";

export const ADMIN_COOKIE = "km_admin";
export const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 дней
const MIN_SECRET_LENGTH = 32;
const LOGIN_WINDOW_MS = 60_000;
const LOGIN_MAX_ATTEMPTS = 5;

function adminPassword(): string | null {
  const value = process.env.ADMIN_PASSWORD;
  return value && value.length > 0 ? value : null;
}

function adminSecret(): string | null {
  const value = process.env.ADMIN_SESSION_SECRET;
  return value && value.length >= MIN_SECRET_LENGTH ? value : null;
}

/** Настроена ли админка (оба env заданы корректно). */
export function isAdminConfigured(): boolean {
  return adminPassword() !== null && adminSecret() !== null;
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

/** Новый подписанный токен сессии (null, если секрет не настроен). */
export function createAdminSessionToken(nowMs: number = Date.now()): string | null {
  const secret = adminSecret();
  if (!secret) return null;
  const payload = Buffer.from(
    JSON.stringify({
      v: 1,
      exp: Math.floor(nowMs / 1000) + ADMIN_SESSION_TTL_SECONDS,
    })
  ).toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

/** Проверка подписи и срока действия токена (можно переиспользовать в importer). */
export function verifyAdminSessionToken(token: string): boolean {
  const secret = adminSecret();
  if (!secret) return false;

  const separator = token.lastIndexOf(".");
  if (separator <= 0) return false;
  const payload = token.slice(0, separator);
  const signature = token.slice(separator + 1);

  const expected = createHmac("sha256", secret).update(payload).digest();
  const provided = Buffer.from(signature, "base64url");
  if (provided.length !== expected.length) return false;
  if (!timingSafeEqual(provided, expected)) return false;

  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return false;
  }
  if (typeof data !== "object" || data === null) return false;
  const exp = (data as { exp?: unknown }).exp;
  return (
    typeof exp === "number" &&
    Number.isFinite(exp) &&
    exp > Math.floor(Date.now() / 1000)
  );
}

/** true, если запрос пришёл с действующей админской cookie. */
export function isAdminRequest(request: Request): boolean {
  // За пределами разрешённого периметра админской сессии нет — даже с верной cookie.
  if (!isAdminAllowed(request)) return false;
  if (!isAdminConfigured()) return false;
  const token = readCookie(request, ADMIN_COOKIE);
  return token !== null && verifyAdminSessionToken(token);
}

/** Сравнение пароля за постоянное время (по SHA-256-хэшам). */
export function verifyAdminPassword(input: string): boolean {
  const password = adminPassword();
  if (!password) return false;
  const actual = createHash("sha256").update(input).digest();
  const expected = createHash("sha256").update(password).digest();
  return timingSafeEqual(actual, expected);
}

/** Защита от CSRF: Origin должен совпадать с Host (учитываем x-forwarded-host). */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Гвард админских мутаций: CSRF (403) + авторизация (401).
 * Возвращает готовый ответ или null, если запрос можно пропускать.
 */
export function requireAdmin(request: Request): NextResponse | null {
  // За пределами разрешённого периметра админки нет — 404, как будто маршрута не существует.
  if (!isAdminAllowed(request)) {
    return publicEdgeNotFound();
  }
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "Запрос отклонён: неверный Origin" },
      { status: 403 }
    );
  }
  if (!isAdminRequest(request)) {
    return NextResponse.json(
      { error: "Требуется авторизация администратора" },
      { status: 401 }
    );
  }
  return null;
}

/** Запрос пришёл по HTTPS — напрямую или через прокси (x-forwarded-proto). */
function isHttpsRequest(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0]?.trim() === "https";
  return new URL(request.url).protocol === "https:";
}

/**
 * Параметры cookie сессии. Secure — только для HTTPS-запросов: браузер
 * молча отбрасывает Secure-cookie поверх HTTP, и админка на LAN-сервере
 * с production-сборкой (http://192.168.x.x:3000) полностью перестаёт работать.
 */
export function adminCookieOptions(request: Request) {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: isHttpsRequest(request),
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  };
}

/** Параметры для удаления cookie сессии. */
export function clearedAdminCookieOptions(request: Request) {
  return { ...adminCookieOptions(request), maxAge: 0 };
}

/**
 * Ключ лимита попыток входа — адрес ближайшего прокси (X-Real-IP), а не IP
 * клиента: клиент подставляет CF-Connecting-IP сам и мог бы подменять его на
 * каждом запросе, обходя лимит.
 */
function loginClientIp(request: Request): string {
  return nearestProxyIp(request) ?? "unknown";
}

const loginAttempts = new Map<string, number[]>();

function recentAttempts(ip: string, now: number): number[] {
  const attempts = (loginAttempts.get(ip) ?? []).filter(
    (time) => now - time < LOGIN_WINDOW_MS
  );
  if (attempts.length === 0) loginAttempts.delete(ip);
  else loginAttempts.set(ip, attempts);
  return attempts;
}

/** Не больше 5 неудачных попыток входа в минуту на IP. */
export function isLoginRateLimited(request: Request): boolean {
  const now = Date.now();
  return recentAttempts(loginClientIp(request), now).length >= LOGIN_MAX_ATTEMPTS;
}

export function registerLoginFailure(request: Request): void {
  const ip = loginClientIp(request);
  const now = Date.now();
  const attempts = recentAttempts(ip, now);
  attempts.push(now);
  loginAttempts.set(ip, attempts);

  // Не даём карте расти бесконечно на долгоживущем процессе
  if (loginAttempts.size > 5000) {
    for (const [key, times] of loginAttempts) {
      if (times.every((time) => now - time >= LOGIN_WINDOW_MS)) {
        loginAttempts.delete(key);
      }
    }
  }
}

export function resetLoginFailures(request: Request): void {
  loginAttempts.delete(loginClientIp(request));
}
