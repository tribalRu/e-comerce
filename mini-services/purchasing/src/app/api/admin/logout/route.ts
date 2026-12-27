// POST /api/admin/logout — удалить cookie админской сессии.

import { NextResponse, type NextRequest } from "next/server";
import {
  ADMIN_COOKIE,
  clearedAdminCookieOptions,
  isSameOrigin,
} from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";

export async function POST(request: NextRequest) {
  if (!isAdminAllowed(request)) return publicEdgeNotFound();
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "Запрос отклонён: неверный Origin" },
      { status: 403 },
    );
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_COOKIE, "", clearedAdminCookieOptions(request));
  return response;
}
