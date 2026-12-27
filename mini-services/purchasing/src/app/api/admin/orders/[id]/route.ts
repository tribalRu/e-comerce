// GET /api/admin/orders/[id] — детали заказа поставщику для админки.

import { NextResponse, type NextRequest } from "next/server";
import { adminFailure, adminReadGuard, NO_STORE } from "@/lib/route-helpers";
import { getPurchaseOrder } from "@/lib/purchase-orders";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const order = await getPurchaseOrder(id);
    return NextResponse.json({ order }, NO_STORE);
  } catch (error) {
    return adminFailure(error, "GET /api/admin/orders/[id]");
  }
}
