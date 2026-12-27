// GET /api/purchasing/orders/[id] — детали заказа поставщику.

import { NextResponse, type NextRequest } from "next/server";
import {
  internalFailure,
  readSignedJson,
} from "@/lib/route-helpers";
import { getPurchaseOrder } from "@/lib/purchase-orders";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  try {
    const { id } = await context.params;
    const order = await getPurchaseOrder(id);
    return NextResponse.json({ order }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return internalFailure(error, "GET /api/purchasing/orders/[id]");
  }
}
