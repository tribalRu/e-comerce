// PUT    /api/admin/warehouses/[id] — редактировать склад.
// DELETE /api/admin/warehouses/[id] — удалить склад без остатков.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminWriteGuard,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { deleteWarehouse, updateWarehouse } from "@/lib/warehouses";
import { updateWarehouseSchema } from "@/lib/validation";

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
  const validated = validateAdmin(updateWarehouseSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const warehouse = await updateWarehouse(id, validated.data);
    return NextResponse.json({ warehouse });
  } catch (error) {
    return adminFailure(error, "PUT /api/admin/warehouses/[id]");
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
    await deleteWarehouse(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return adminFailure(error, "DELETE /api/admin/warehouses/[id]");
  }
}
