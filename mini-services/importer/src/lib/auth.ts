import { createHmac, timingSafeEqual } from "node:crypto";
import { ForbiddenError, UnauthorizedError } from "./api/errors";
import { env } from "./env";

/**
 * Проверка админской сессии для API импорта.
 *
 * Логика намеренно совпадает с src/lib/admin-auth.ts основного сайта:
 * cookie km_admin = base64url(JSON {"v":1,"exp":<unix>}) + "." + HMAC-SHA256.
 * Cookie не привязана к порту, поэтому сессия, выданная сайтом на :3000,
 * действует и в importer на :3001 — важен только общий ADMIN_SESSION_SECRET.
 *
 * Импортировать модуль основного сайта нельзя: он требует ADMIN_PASSWORD
 * (которого у importer нет) и живёт в другом пакете/рантайме. При изменении
 * формата токена правьте оба файла синхронно.
 */

export const ADMIN_COOKIE = "km_admin";

const MIN_SECRET_LENGTH = 32;

function adminSecret(): string | null {
  const value = env.ADMIN_SESSION_SECRET;
  return value && value.length >= MIN_SECRET_LENGTH ? value : null;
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

/** Проверка подписи и срока действия токена без обращения к БД. */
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
  if (!adminSecret()) return false;
  const token = readCookie(request, ADMIN_COOKIE);
  return token !== null && verifyAdminSessionToken(token);
}

/** Origin должен совпадать с Host (с учётом обратного прокси). */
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
 * Гвард эндпоинтов импорта: для мутаций сначала CSRF (403), затем сессия (401).
 * Бросает типизированные ошибки — маршрут превращает их в JSON через errorResponse.
 */
export function requireAdmin(request: Request): void {
  const isSafeMethod = request.method === "GET" || request.method === "HEAD";

  if (!isSafeMethod && !isSameOrigin(request)) {
    throw new ForbiddenError();
  }

  if (!isAdminRequest(request)) {
    throw new UnauthorizedError();
  }
}
