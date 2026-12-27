// PUT    /api/admin/suppliers/[id] — редактировать поставщика.
// DELETE /api/admin/suppliers/[id] — удалить поставщика.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminWriteGuard,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { deleteSupplier, updateSupplier } from "@/lib/suppliers";
import { updateSupplierSchema } from "@/lib/validation";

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
  const validated = validateAdmin(updateSupplierSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const supplier = await updateSupplier(id, validated.data);
    return NextResponse.json({ supplier });
  } catch (error) {
    return adminFailure(error, "PUT /api/admin/suppliers/[id]");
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
    await deleteSupplier(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return adminFailure(error, "DELETE /api/admin/suppliers/[id]");
  }
}
