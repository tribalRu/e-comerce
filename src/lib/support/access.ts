// Токен гостя для чата поддержки: 32 случайных байта в httpOnly-cookie
// km_support, в БД хранится только SHA-256 (SupportConversation.accessTokenHash).
// Вошедший покупатель опознаётся сессией, без гостевой cookie.

import { createHash, randomBytes } from "node:crypto";

export const SUPPORT_COOKIE = "km_support";
export const SUPPORT_COOKIE_MAX_AGE = 2_592_000; // 30 дней

/** Новый непредсказуемый токен гостя (base64url, 43 символа). */
export function newSupportToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Хэш токена для хранения и поиска диалога в БД. */
export function hashSupportToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Токен гостя из cookie запроса; null — cookie нет или она пустая. */
export function readSupportToken(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== SUPPORT_COOKIE) continue;
    const value = part.slice(separator + 1).trim();
    if (!value) return null;
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

/** Параметры cookie гостя: secure только по HTTPS-запросу (proxy или напрямую). */
export function supportCookieOptions(request: Request): {
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: "/";
  maxAge: number;
} {
  const forwarded = request.headers.get("x-forwarded-proto");
  const secure =
    (forwarded !== null && forwarded.trim().toLowerCase().startsWith("https")) ||
    new URL(request.url).protocol === "https:";
  return {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: SUPPORT_COOKIE_MAX_AGE,
  };
}
