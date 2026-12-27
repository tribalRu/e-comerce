import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Проверка живости сервиса закупок (systemd/деплой).
export async function GET(): Promise<NextResponse> {
  return NextResponse.json({ ok: true });
}
