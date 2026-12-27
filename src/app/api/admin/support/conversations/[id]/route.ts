// GET /api/admin/support/conversations/[id] - диалог, сообщения и безопасная сводка заказа.
// PATCH - смена статуса open/closed (closed проставляет closedAt).

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isAdminRequest, requireAdmin } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { loadSupportOrder, type SupportOrderSummary } from "@/lib/support/orders";
import {
  getSupportConversationForAdmin,
  setSupportConversationStatus,
} from "@/lib/support/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" } as const;

const statusSchema = z.object({ status: z.enum(["open", "closed"]) }).strict();

function unauthorized(): NextResponse {
  return NextResponse.json(
    { error: "Требуется авторизация администратора" },
    { status: 401, headers: NO_STORE },
  );
}

function notFound(): NextResponse {
  return NextResponse.json(
    { error: "Диалог не найден" },
    { status: 404, headers: NO_STORE },
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    if (!isAdminAllowed(request)) return publicEdgeNotFound();
    if (!isAdminRequest(request)) return unauthorized();

    const { id } = await params;
    const found = await getSupportConversationForAdmin(id);
    if (!found) return notFound();

    let order: SupportOrderSummary | null = null;
    let orderUnavailable = false;
    if (found.conversation.orderId && found.conversation.userId) {
      const loaded = await loadSupportOrder(
        found.conversation.userId,
        found.conversation.orderId,
      );
      if (loaded.state === "ok") order = loaded.order;
      else if (loaded.state === "unavailable") orderUnavailable = true;
    }

    return NextResponse.json(
      {
        conversation: found.conversation,
        messages: found.messages,
        order,
        orderUnavailable,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error("GET /api/admin/support/conversations/[id]:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500, headers: NO_STORE },
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const denied = requireAdmin(request);
    if (denied) {
      denied.headers.set("cache-control", "no-store");
      return denied;
    }

    const parsed = statusSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Некорректный статус диалога" },
        { status: 400, headers: NO_STORE },
      );
    }
    const { id } = await params;
    const updated = await setSupportConversationStatus(id, parsed.data.status);
    if (!updated) return notFound();
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    console.error("PATCH /api/admin/support/conversations/[id]:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500, headers: NO_STORE },
    );
  }
}
