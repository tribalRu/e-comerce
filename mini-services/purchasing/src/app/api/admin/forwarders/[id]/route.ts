// PUT    /api/admin/forwarders/[id] — редактировать форвардера.
// DELETE /api/admin/forwarders/[id] — удалить форвардера.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminWriteGuard,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { deleteForwarder, updateForwarder } from "@/lib/forwarders";
import { updateForwarderSchema } from "@/lib/validation";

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
  const validated = validateAdmin(updateForwarderSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const forwarder = await updateForwarder(id, validated.data);
    return NextResponse.json({ forwarder });
  } catch (error) {
    return adminFailure(error, "PUT /api/admin/forwarders/[id]");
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
    await deleteForwarder(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return adminFailure(error, "DELETE /api/admin/forwarders/[id]");
  }
}
