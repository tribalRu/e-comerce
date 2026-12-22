// Кто голосует за отзыв и жалуется на него.
//
// Вошедший пользователь идентифицируется аккаунтом (user:<id>), гость -
// анонимной httpOnly-cookie km_voter (guest:<uuid>). Ключ хранится в
// ReviewVote/ReviewReport, unique-индекс не даёт проголосовать дважды.

import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";

export const VOTER_COOKIE = "km_voter";
const VOTER_COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // год
const GUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Уже существующий ключ голосующего (без создания нового): для чтения. */
export async function readVoterKey(request: NextRequest): Promise<string | null> {
  const session = await auth.api.getSession({ headers: request.headers });
  if (session) return `user:${session.user.id}`;
  const guest = request.cookies.get(VOTER_COOKIE)?.value;
  return guest && GUEST_ID.test(guest) ? `guest:${guest}` : null;
}

/**
 * Ключ для записи голоса/жалобы. Гостю без cookie выдаётся новый id:
 * guestId нужно вернуть в Set-Cookie ответа (setVoterCookie).
 */
export async function voterKeyForWrite(
  request: NextRequest,
): Promise<{ key: string; guestId: string | null }> {
  const session = await auth.api.getSession({ headers: request.headers });
  if (session) return { key: `user:${session.user.id}`, guestId: null };
  const existing = request.cookies.get(VOTER_COOKIE)?.value;
  if (existing && GUEST_ID.test(existing)) {
    return { key: `guest:${existing}`, guestId: null };
  }
  const guestId = randomUUID();
  return { key: `guest:${guestId}`, guestId };
}

/** Запоминает анонимный id гостя, чтобы повторная попытка не прошла. */
export function setVoterCookie(
  response: NextResponse,
  request: NextRequest,
  guestId: string,
): void {
  const forwarded = request.headers.get("x-forwarded-proto");
  const secure = forwarded ? forwarded.split(",")[0]?.trim() === "https" : request.nextUrl.protocol === "https:";
  response.cookies.set(VOTER_COOKIE, guestId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: VOTER_COOKIE_MAX_AGE,
    ...(secure ? { secure: true } : {}),
  });
}
