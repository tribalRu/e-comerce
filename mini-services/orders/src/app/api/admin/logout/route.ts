// POST /api/admin/logout — выход из админки: удаляет cookie km_admin.
// CSRF: Origin обязан совпадать с Host. Ответ: 200 { ok: true } | 403.

import { NextResponse, type NextRequest } from "next/server";
import {
  ADMIN_COOKIE,
  clearedAdminCookieOptions,
  isSameOrigin,
} from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";

export async function POST(request: NextRequest) {
  // На публичном периметре админки нет — 404, как будто маршрута не существует.
  if (!isAdminAllowed(request)) {
    return publicEdgeNotFound();
  }

  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "Запрос отклонён: неверный Origin" },
      { status: 403 }
    );
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_COOKIE, "", clearedAdminCookieOptions(request));
  return response;
}
