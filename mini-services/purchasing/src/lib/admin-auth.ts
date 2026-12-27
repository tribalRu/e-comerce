import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const ADMIN_COOKIE = "km_admin";
export const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 дней

const MIN_SECRET_LENGTH = 32;

function adminPassword(): string | null {
  const value = process.env.ADMIN_PASSWORD;
  return value && value.length > 0 ? value : null;
}

function adminSecret(): string | null {
  const value = process.env.ADMIN_SESSION_SECRET;
  return value && value.length >= MIN_SECRET_LENGTH ? value : null;
}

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
    return part.slice(separator + 1).trim();
  }
  return null;
}

export function createAdminSessionToken(nowMs: number = Date.now()): string | null {
  const secret = adminSecret();
  if (!secret) return null;
  const payload = Buffer.from(
    JSON.stringify({
      v: 1,
      exp: Math.floor(nowMs / 1000) + ADMIN_SESSION_TTL_SECONDS,
    }),
  ).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyAdminSessionToken(token: string): boolean {
  const secret = adminSecret();
  if (!secret) return false;
  const separator = token.lastIndexOf(".");
  if (separator <= 0) return false;
  const payload = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  const expected = createHmac("sha256", secret).update(payload).digest();
  const provided = Buffer.from(signature, "base64url");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return false;
  }
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return typeof data.exp === "number" && data.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export function isAdminRequest(request: Request): boolean {
  if (!isAdminConfigured()) return false;
  const token = readCookie(request, ADMIN_COOKIE);
  return token !== null && verifyAdminSessionToken(token);
}
