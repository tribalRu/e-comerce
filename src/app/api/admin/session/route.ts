// GET /api/admin/session — статус админской сессии для UI.
// Ответ всегда 200 { admin: boolean }; cookie не создаёт и не меняет.

import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { isPublicEdgeRequest, publicEdgeNotFound } from "@/lib/access-control";

export async function GET(request: NextRequest) {
  // На публичном периметре админки нет — 404 (UI по этому ответу не рисует вход).
  if (isPublicEdgeRequest(request)) {
    return publicEdgeNotFound();
  }

  return NextResponse.json(
    { admin: isAdminRequest(request) },
    { headers: { "Cache-Control": "no-store" } }
  );
}
