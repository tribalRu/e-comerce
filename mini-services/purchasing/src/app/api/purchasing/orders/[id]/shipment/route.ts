// GET /api/purchasing/orders/[id]/shipment — детали отправки заказа.
// Возвращает все отправки заказа и последнюю как shipment.

import { NextResponse, type NextRequest } from "next/server";
import {
  internalFailure,
  readSignedJson,
} from "@/lib/route-helpers";
import { getOrderShipments } from "@/lib/shipments";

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
    const shipments = await getOrderShipments(id);
    return NextResponse.json(
      { shipments, shipment: shipments.length > 0 ? shipments[shipments.length - 1] : null },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return internalFailure(error, "GET /api/purchasing/orders/[id]/shipment");
  }
}
