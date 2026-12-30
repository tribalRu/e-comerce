// POST /api/admin/mail/sync — проверить почту Gmail (IMAP) и подтянуть
// события доставки из писем Amazon/Walmart/Target.
// ?force=1 — игнорировать минутный троттлинг.

import { NextResponse, type NextRequest } from "next/server";
import { adminWriteGuard } from "@/lib/route-helpers";
import { syncMailInbox } from "@/lib/mail-sync";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;
  const force = request.nextUrl.searchParams.get("force") === "1";
  try {
    const result = await syncMailInbox({ force });
    return NextResponse.json(result);
  } catch (error) {
    console.error("POST /api/admin/mail/sync", error);
    return NextResponse.json(
      { error: "Не удалось проверить почту" },
      { status: 500 },
    );
  }
}
