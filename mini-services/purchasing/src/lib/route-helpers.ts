// Общие помощники роутов: разбор JSON и ошибок для внутреннего (HMAC) API
// и админских (cookie) роутов.

import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import {
  isAdminRequest,
  requireAdmin,
} from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { PurchasingError } from "@/lib/errors";
import { internalError, readInternalBody } from "@/lib/internal-auth";

export type InternalReadResult =
  | { ok: true; json: unknown }
  | { ok: false; response: NextResponse };

/** Проверка HMAC и разбор JSON тела (пустое тело → undefined). */
export async function readSignedJson(request: Request): Promise<InternalReadResult> {
  const raw = await readInternalBody(request);
  if (!raw.ok) return { ok: false, response: raw.response };
  if (raw.body.trim() === "") return { ok: true, json: undefined };
  try {
    return { ok: true, json: JSON.parse(raw.body) };
  } catch {
    return { ok: false, response: internalError(400, "INVALID_JSON", "Некорректный JSON") };
  }
}

export function internalFailure(error: unknown, context: string): NextResponse {
  if (error instanceof PurchasingError) {
    return internalError(error.status, error.code, error.message);
  }
  console.error(context, error);
  return internalError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
}

export function adminFailure(error: unknown, context: string): NextResponse {
  if (error instanceof PurchasingError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(context, error);
  return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
}

export type AdminReadResult =
  | { ok: true; json: unknown }
  | { ok: false; response: NextResponse };

/** Гвард админского GET: доступ по периметру + cookie (Origin не проверяется). */
export function adminReadGuard(request: Request): NextResponse | null {
  if (!isAdminAllowed(request)) return publicEdgeNotFound();
  if (!isAdminRequest(request)) {
    return NextResponse.json(
      { error: "Требуется авторизация администратора" },
      { status: 401 },
    );
  }
  return null;
}

/** Гвард админской мутации: периметр + CSRF + cookie. */
export function adminWriteGuard(request: Request): NextResponse | null {
  return requireAdmin(request);
}

/** Разбор JSON тела админского запроса: 400 при некорректном JSON. */
export async function readAdminJson(request: Request): Promise<AdminReadResult> {
  const json = await request.json().catch(() => null);
  if (json === null || typeof json !== "object" || Array.isArray(json)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Некорректное тело запроса" }, { status: 400 }),
    };
  }
  return { ok: true, json };
}

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: NextResponse };

export function validateInternal<T>(
  schema: ZodType<T>,
  input: unknown,
): ValidationResult<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      response: internalError(
        400,
        "INVALID_BODY",
        parsed.error.issues[0]?.message ?? "Неверные данные",
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

export function validateAdmin<T>(
  schema: ZodType<T>,
  input: unknown,
): ValidationResult<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Неверные данные" },
        { status: 400 },
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

export function badData(message: string): NextResponse {
  return NextResponse.json({ error: message }, { status: 400 });
}

export const NO_STORE = { headers: { "cache-control": "no-store" } } as const;
