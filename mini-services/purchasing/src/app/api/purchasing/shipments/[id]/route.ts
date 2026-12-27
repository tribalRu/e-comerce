// PUT    /api/purchasing/shipments/[id] — обновить отправку.
// DELETE /api/purchasing/shipments/[id] — удалить отправку.

import { NextResponse, type NextRequest } from "next/server";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { deleteShipment, updateShipment } from "@/lib/shipments";
import { updateShipmentSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(updateShipmentSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const shipment = await updateShipment(id, validated.data);
    return NextResponse.json({ shipment });
  } catch (error) {
    return internalFailure(error, "PUT /api/purchasing/shipments/[id]");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  try {
    const { id } = await context.params;
    await deleteShipment(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return internalFailure(error, "DELETE /api/purchasing/shipments/[id]");
  }
}
