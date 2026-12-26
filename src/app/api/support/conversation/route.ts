// GET /api/support/conversation - последний диалог текущего зрителя.
// История отдаётся независимо от доступности чата; доступность идёт рядом.

import { NextResponse, type NextRequest } from "next/server";
import { getSupportSettings } from "@/lib/support/availability";
import { getCustomerConversation } from "@/lib/support/store";
import { resolveSupportViewer } from "@/lib/support/viewer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" } as const;

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const viewer = await resolveSupportViewer(request);
    const settings = await getSupportSettings();
    const thread = await getCustomerConversation(viewer);
    return NextResponse.json(
      {
        availability: {
          enabled: settings.enabled,
          available: settings.available,
          scheduleText: settings.scheduleText,
        },
        viewer: { kind: viewer.kind },
        conversation: thread?.conversation ?? null,
        messages: thread?.messages ?? [],
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error("GET /api/support/conversation:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500, headers: NO_STORE },
    );
  }
}
