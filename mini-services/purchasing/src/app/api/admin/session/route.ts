// GET /api/admin/session — статус админской сессии для UI (cookie не меняет).

import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";

export async function GET(request: NextRequest) {
  if (!isAdminAllowed(request)) return publicEdgeNotFound();
  return NextResponse.json(
    { admin: isAdminRequest(request) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
