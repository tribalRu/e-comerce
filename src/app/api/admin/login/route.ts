// POST /api/admin/login — вход в админку по паролю из ADMIN_PASSWORD.
// CSRF: Origin обязан совпадать с Host. Лимит: 5 неудачных попыток в минуту на IP.
// Ответ: 200 { ok: true } + httpOnly-cookie km_admin | 400 | 401 | 403 | 429.

import { NextResponse, type NextRequest } from "next/server";
import {
  ADMIN_COOKIE,
  adminCookieOptions,
  createAdminSessionToken,
  isAdminConfigured,
  isLoginRateLimited,
  isSameOrigin,
  registerLoginFailure,
  resetLoginFailures,
  verifyAdminPassword,
} from "@/lib/admin-auth";
import { isPublicEdgeRequest, publicEdgeNotFound } from "@/lib/access-control";

export async function POST(request: NextRequest) {
  // На публичном периметре входа в админку нет — 404.
  if (isPublicEdgeRequest(request)) {
    return publicEdgeNotFound();
  }

  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "Запрос отклонён: неверный Origin" },
      { status: 403 }
    );
  }

  if (isLoginRateLimited(request)) {
    return NextResponse.json(
      { error: "Слишком много попыток входа. Попробуйте через минуту." },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => null);
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Некорректное тело запроса" },
      { status: 400 }
    );
  }

  const password = (body as Record<string, unknown>).password;
  if (typeof password !== "string") {
    registerLoginFailure(request);
    return NextResponse.json({ error: "Неверный пароль" }, { status: 401 });
  }

  // Если env не заданы, админка полностью закрыта
  if (!isAdminConfigured() || !verifyAdminPassword(password)) {
    registerLoginFailure(request);
    return NextResponse.json({ error: "Неверный пароль" }, { status: 401 });
  }

  const token = createAdminSessionToken();
  if (!token) {
    return NextResponse.json({ error: "Неверный пароль" }, { status: 401 });
  }

  resetLoginFailures(request);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_COOKIE, token, adminCookieOptions());
  return response;
}
