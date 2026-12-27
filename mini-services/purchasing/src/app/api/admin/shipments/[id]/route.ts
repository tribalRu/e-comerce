// PUT    /api/admin/shipments/[id] — обновить отправку.
// DELETE /api/admin/shipments/[id] — удалить отправку.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminWriteGuard,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { deleteShipment, updateShipment } from "@/lib/shipments";
import { updateShipmentSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(updateShipmentSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const shipment = await updateShipment(id, validated.data);
    return NextResponse.json({ shipment });
  } catch (error) {
    return adminFailure(error, "PUT /api/admin/shipments/[id]");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    await deleteShipment(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return adminFailure(error, "DELETE /api/admin/shipments/[id]");
  }
}
