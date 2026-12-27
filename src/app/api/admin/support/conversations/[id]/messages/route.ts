// POST /api/admin/support/conversations/[id]/messages - ответ администратора.
// Тело: { body, clientId }; идемпотентность по clientId, закрытый диалог → 409.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { addAdminMessage } from "@/lib/support/store";
import { mirrorSupportMessage } from "@/lib/telegram-support";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" } as const;

const messageSchema = z
  .object({
    body: z.string().trim().min(1).max(4000),
    clientId: z.string().trim().min(1).max(64),
  })
  .strict();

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

    const parsed = messageSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Неверные данные запроса" },
        { status: 400, headers: NO_STORE },
      );
    }

    const { id } = await params;
    const result = await addAdminMessage({
      conversationId: id,
      body: parsed.data.body,
      clientId: parsed.data.clientId,
      adminLabel: "Поддержка",
    });
    if (!result.ok) {
      return NextResponse.json(
        {
          error:
            result.reason === "not_found" ? "Диалог не найден" : "Диалог закрыт",
        },
        { status: result.reason === "not_found" ? 404 : 409, headers: NO_STORE },
      );
    }
    if (result.created) {
      void mirrorSupportMessage(id, result.message.id);
    }
    return NextResponse.json({ message: result.message }, { headers: NO_STORE });
  } catch (error) {
    console.error("POST /api/admin/support/conversations/[id]/messages:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500, headers: NO_STORE },
    );
  }
}
