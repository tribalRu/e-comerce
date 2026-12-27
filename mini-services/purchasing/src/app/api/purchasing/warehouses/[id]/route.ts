// PUT    /api/purchasing/warehouses/[id] — редактировать склад.
// DELETE /api/purchasing/warehouses/[id] — удалить склад без остатков.

import { NextResponse, type NextRequest } from "next/server";
import { updateWarehouseSchema } from "@/lib/validation";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { deleteWarehouse, updateWarehouse } from "@/lib/warehouses";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(updateWarehouseSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const warehouse = await updateWarehouse(id, validated.data);
    return NextResponse.json({ warehouse });
  } catch (error) {
    return internalFailure(error, "PUT /api/purchasing/warehouses/[id]");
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
    await deleteWarehouse(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return internalFailure(error, "DELETE /api/purchasing/warehouses/[id]");
  }
}
