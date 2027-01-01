// POST /api/admin/orders/[id]/track/sync — подтянуть сканы перевозчика
// по трек-номеру заказа (universal-parcel-scraper), ?force=1 — без троттлинга.

import { NextResponse, type NextRequest } from "next/server";
import { adminFailure, adminWriteGuard } from "@/lib/route-helpers";
import { syncOrderCarrierTracking } from "@/lib/carrier-track";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;
  const force = request.nextUrl.searchParams.get("force") === "1";
  try {
    const { id } = await context.params;
    const result = await syncOrderCarrierTracking(id, { force });
    return NextResponse.json(result);
  } catch (error) {
    return adminFailure(error, "POST /api/admin/orders/[id]/track/sync");
  }
}
