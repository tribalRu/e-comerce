// POST /api/support/conversations - первый контакт и первое сообщение.
// Гость передаёт имя и хотя бы один контакт, получает cookie km_support;
// вошедший может привязать свой заказ (orderId). Существующий открытый
// диалог возвращается без создания нового. Недоступный чат → 403.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { nearestProxyIp } from "@/lib/access-control";
import { isSameOrigin } from "@/lib/admin-auth";
import { SUPPORT_COOKIE, supportCookieOptions } from "@/lib/support/access";
import { getSupportSettings } from "@/lib/support/availability";
import { verifySupportOrder } from "@/lib/support/orders";
import { allowSupportRequest } from "@/lib/support/rate-limit";
import { createConversationWithMessage } from "@/lib/support/store";
import { resolveSupportViewer } from "@/lib/support/viewer";
import { mirrorSupportMessage } from "@/lib/telegram-support";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" } as const;
const START_LIMIT = 5;
const START_WINDOW_MS = 10 * 60 * 1000;

const createSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  clientId: z.string().trim().min(1).max(64),
  sourcePage: z.string().trim().max(500).optional(),
  guestName: z.string().trim().max(100).optional(),
  contactEmail: z.string().trim().max(200).optional(),
  contactPhone: z.string().trim().max(30).optional(),
  orderId: z.string().trim().max(64).optional(),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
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
    if (!allowSupportRequest(`start:${ip}`, START_LIMIT, START_WINDOW_MS)) {
      return NextResponse.json(
        { error: "Слишком много запросов, попробуйте позже" },
        { status: 429, headers: NO_STORE },
      );
    }

    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Неверные данные запроса" },
        { status: 400, headers: NO_STORE },
      );
    }
    const data = parsed.data;
    const viewer = await resolveSupportViewer(request);

    let guest: { guestName: string; contactEmail: string; contactPhone: string } | undefined;
    let order: { id: string; number: string } | null = null;

    if (viewer.kind === "guest") {
      const guestName = data.guestName ?? "";
      const contactEmail = data.contactEmail ?? "";
      const contactPhone = data.contactPhone ?? "";
      if (!guestName) {
        return NextResponse.json(
          { error: "Укажите имя" },
          { status: 400, headers: NO_STORE },
        );
      }
      if (!contactEmail && !contactPhone) {
        return NextResponse.json(
          { error: "Укажите email или телефон" },
          { status: 400, headers: NO_STORE },
        );
      }
      if (data.orderId) {
        return NextResponse.json(
          { error: "Заказ можно привязать только после входа" },
          { status: 400, headers: NO_STORE },
        );
      }
      guest = { guestName, contactEmail, contactPhone };
    } else if (data.orderId) {
      const verified = await verifySupportOrder(viewer.userId, data.orderId);
      if (verified.state === "invalid") {
        return NextResponse.json(
          { error: "Заказ не найден" },
          { status: 400, headers: NO_STORE },
        );
      }
      if (verified.state === "unavailable") {
        return NextResponse.json(
          { error: "Сервис заказов временно недоступен" },
          { status: 503, headers: NO_STORE },
        );
      }
      order = verified.order;
    }

    const created = await createConversationWithMessage({
      viewer,
      guest,
      order,
      body: data.body,
      clientId: data.clientId,
      sourcePage: data.sourcePage,
    });
    const firstMessage = created.messages[0];
    if (created.created && firstMessage) {
      void mirrorSupportMessage(created.conversation.id, firstMessage.id);
    }

    const response = NextResponse.json(
      { conversation: created.conversation, messages: created.messages },
      { headers: NO_STORE },
    );
    if (created.token) {
      response.cookies.set(SUPPORT_COOKIE, created.token, supportCookieOptions(request));
    }
    return response;
  } catch (error) {
    console.error("POST /api/support/conversations:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500, headers: NO_STORE },
    );
  }
}
