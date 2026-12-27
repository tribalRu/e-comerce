// GET  /api/purchasing/shipments — список отправок (фильтры type/status/purchaseOrderId).
// POST /api/purchasing/shipments — создать отправку.

import { NextResponse, type NextRequest } from "next/server";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { createShipment, listShipments } from "@/lib/shipments";
import { createShipmentSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const params = request.nextUrl.searchParams;
  const limitRaw = Number(params.get("limit") ?? 200);
  try {
    const shipments = await listShipments({
      type: params.get("type") ?? undefined,
      status: params.get("status") ?? undefined,
      purchaseOrderId: params.get("purchaseOrderId") ?? undefined,
      limit: Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
    });
    return NextResponse.json({ shipments }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return internalFailure(error, "GET /api/purchasing/shipments");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(createShipmentSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const shipment = await createShipment(validated.data);
    return NextResponse.json({ shipment }, { status: 201 });
  } catch (error) {
    return internalFailure(error, "POST /api/purchasing/shipments");
  }
}
