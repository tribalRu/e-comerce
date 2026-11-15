// GET /api/admin/session — статус админской сессии для UI.
// Ответ всегда 200 { admin: boolean }; cookie не создаёт и не меняет.

import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";

export async function GET(request: NextRequest) {
  return NextResponse.json(
    { admin: isAdminRequest(request) },
    { headers: { "Cache-Control": "no-store" } }
  );
}
