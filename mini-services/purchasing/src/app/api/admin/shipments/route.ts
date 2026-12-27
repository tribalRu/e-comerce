// GET  /api/admin/shipments — список отправок.
// POST /api/admin/shipments — создать отправку.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminReadGuard,
  adminWriteGuard,
  NO_STORE,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { createShipment, listShipments } from "@/lib/shipments";
import { createShipmentSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;

  const params = request.nextUrl.searchParams;
  const limitRaw = Number(params.get("limit") ?? 200);
  try {
    const shipments = await listShipments({
      type: params.get("type") ?? undefined,
      status: params.get("status") ?? undefined,
      purchaseOrderId: params.get("purchaseOrderId") ?? undefined,
      limit: Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
    });
    return NextResponse.json({ shipments }, NO_STORE);
  } catch (error) {
    return adminFailure(error, "GET /api/admin/shipments");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(createShipmentSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const shipment = await createShipment(validated.data);
    return NextResponse.json({ shipment }, { status: 201 });
  } catch (error) {
    return adminFailure(error, "POST /api/admin/shipments");
  }
}
