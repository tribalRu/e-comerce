// PUT    /api/purchasing/suppliers/[id] — редактировать поставщика.
// DELETE /api/purchasing/suppliers/[id] — удалить (если нет заказов).

import { NextResponse, type NextRequest } from "next/server";
import { updateSupplierSchema } from "@/lib/validation";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { deleteSupplier, updateSupplier } from "@/lib/suppliers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(updateSupplierSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const supplier = await updateSupplier(id, validated.data);
    return NextResponse.json({ supplier });
  } catch (error) {
    return internalFailure(error, "PUT /api/purchasing/suppliers/[id]");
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
    await deleteSupplier(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return internalFailure(error, "DELETE /api/purchasing/suppliers/[id]");
  }
}
