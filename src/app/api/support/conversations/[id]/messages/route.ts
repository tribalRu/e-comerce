// POST /api/support/conversations/[id]/messages - сообщение покупателя.
// Тело: { body, clientId }. clientId обязателен для идемпотентности.
// Чужой/несуществующий диалог → 404, закрытый → 409, недоступный чат → 403.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { nearestProxyIp } from "@/lib/access-control";
import { isSameOrigin } from "@/lib/admin-auth";
import { getSupportSettings } from "@/lib/support/availability";
import { allowSupportRequest } from "@/lib/support/rate-limit";
import { addCustomerMessage } from "@/lib/support/store";
import { resolveSupportViewer } from "@/lib/support/viewer";
import { mirrorSupportMessage } from "@/lib/telegram-support";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" } as const;
const MESSAGE_LIMIT = 15;
const MESSAGE_WINDOW_MS = 60 * 1000;

const messageSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  clientId: z.string().trim().min(1).max(64),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json(
        { error: "Запрос отклонён: неверный Origin" },
        { status: 403, headers: NO_STORE },
      );
    }

    const settings = await getSupportSettings();
    if (!settings.enabled || !settings.available) {
      return NextResponse.json(
        { error: "Чат поддержки сейчас недоступен" },
        { status: 403, headers: NO_STORE },
      );
    }

    const ip = nearestProxyIp(request) ?? "unknown";
    if (!allowSupportRequest(`message:${ip}`, MESSAGE_LIMIT, MESSAGE_WINDOW_MS)) {
      return NextResponse.json(
        { error: "Слишком много запросов, попробуйте позже" },
        { status: 429, headers: NO_STORE },
      );
    }

    const parsed = messageSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Неверные данные запроса" },
        { status: 400, headers: NO_STORE },
      );
    }

    const { id } = await params;
    const viewer = await resolveSupportViewer(request);
    const result = await addCustomerMessage({
      viewer,
      conversationId: id,
      body: parsed.data.body,
      clientId: parsed.data.clientId,
    });
    if (!result.ok) {
      if (result.reason === "not_found") {
        return NextResponse.json(
          { error: "Диалог не найден" },
          { status: 404, headers: NO_STORE },
        );
      }
      return NextResponse.json(
        { error: "Диалог закрыт" },
        { status: 409, headers: NO_STORE },
      );
    }
    if (result.created) {
      void mirrorSupportMessage(id, result.message.id);
    }
    return NextResponse.json({ message: result.message }, { headers: NO_STORE });
  } catch (error) {
    console.error("POST /api/support/conversations/[id]/messages:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500, headers: NO_STORE },
    );
  }
}
