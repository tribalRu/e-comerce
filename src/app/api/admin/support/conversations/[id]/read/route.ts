// POST /api/admin/support/conversations/[id]/read - сброс счётчика непрочитанных админом.

import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { markSupportConversationRead } from "@/lib/support/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" } as const;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const denied = requireAdmin(request);
    if (denied) {
      denied.headers.set("cache-control", "no-store");
      return denied;
    }

    const { id } = await params;
    const updated = await markSupportConversationRead(id);
    if (!updated) {
      return NextResponse.json(
        { error: "Диалог не найден" },
        { status: 404, headers: NO_STORE },
      );
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    console.error("POST /api/admin/support/conversations/[id]/read:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500, headers: NO_STORE },
    );
  }
}
