// GET/PATCH /api/admin/support/settings - настройки доступности чата поддержки.
// Показываются и меняются только администратором; читаются из БД без кэша.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isAdminRequest, requireAdmin } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import {
  getSupportSettings,
  saveSupportSettings,
  validateSupportSchedule,
} from "@/lib/support/availability";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" } as const;

const patchSchema = z
  .object({ enabled: z.boolean(), schedule: z.unknown() })
  .strict();

function unauthorized(): NextResponse {
  return NextResponse.json(
    { error: "Требуется авторизация администратора" },
    { status: 401, headers: NO_STORE },
  );
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    if (!isAdminAllowed(request)) return publicEdgeNotFound();
    if (!isAdminRequest(request)) return unauthorized();
    return NextResponse.json(await getSupportSettings(), { headers: NO_STORE });
  } catch (error) {
    console.error("GET /api/admin/support/settings:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500, headers: NO_STORE },
    );
  }
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  try {
    const denied = requireAdmin(request);
    if (denied) {
      denied.headers.set("cache-control", "no-store");
      return denied;
    }

    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Некорректные данные настроек" },
        { status: 400, headers: NO_STORE },
      );
    }
    const schedule = validateSupportSchedule(parsed.data.schedule);
    if (!schedule) {
      return NextResponse.json(
        { error: "Некорректное расписание" },
        { status: 400, headers: NO_STORE },
      );
    }
    const settings = await saveSupportSettings({ enabled: parsed.data.enabled, schedule });
    return NextResponse.json(settings, { headers: NO_STORE });
  } catch (error) {
    console.error("PATCH /api/admin/support/settings:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500, headers: NO_STORE },
    );
  }
}
