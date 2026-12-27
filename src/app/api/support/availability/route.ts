// GET /api/support/availability - доступность чата поддержки без авторизации.
// Ответ: { enabled, available, scheduleText }.

import { NextResponse } from "next/server";
import { getSupportSettings } from "@/lib/support/availability";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" } as const;

export async function GET(): Promise<NextResponse> {
  try {
    const { enabled, available, scheduleText } = await getSupportSettings();
    return NextResponse.json(
      { enabled, available, scheduleText },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error("GET /api/support/availability:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500, headers: NO_STORE },
    );
  }
}
