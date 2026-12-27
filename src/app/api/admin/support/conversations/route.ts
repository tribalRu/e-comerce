// GET /api/admin/support/conversations - список диалогов поддержки для админки.
// ?status=open|closed|all (по умолчанию open); остальные значения → 400.

import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import {
  listSupportConversations,
  type SupportConversationStatus,
} from "@/lib/support/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" } as const;

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    if (!isAdminAllowed(request)) return publicEdgeNotFound();
    if (!isAdminRequest(request)) {
      return NextResponse.json(
        { error: "Требуется авторизация администратора" },
        { status: 401, headers: NO_STORE },
      );
    }

    const raw = request.nextUrl.searchParams.get("status") ?? "open";
    if (raw !== "open" && raw !== "closed" && raw !== "all") {
      return NextResponse.json(
        { error: "Некорректный статус диалога" },
        { status: 400, headers: NO_STORE },
      );
    }
    const status: SupportConversationStatus | "all" = raw;
    const items = await listSupportConversations({ status });
    return NextResponse.json({ items }, { headers: NO_STORE });
  } catch (error) {
    console.error("GET /api/admin/support/conversations:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500, headers: NO_STORE },
    );
  }
}
