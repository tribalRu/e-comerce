// PUT    /api/purchasing/forwarders/[id] — редактировать форвардера.
// DELETE /api/purchasing/forwarders/[id] — удалить форвардера.

import { NextResponse, type NextRequest } from "next/server";
import { updateForwarderSchema } from "@/lib/validation";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { deleteForwarder, updateForwarder } from "@/lib/forwarders";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(updateForwarderSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const forwarder = await updateForwarder(id, validated.data);
    return NextResponse.json({ forwarder });
  } catch (error) {
    return internalFailure(error, "PUT /api/purchasing/forwarders/[id]");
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
    await deleteForwarder(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return internalFailure(error, "DELETE /api/purchasing/forwarders/[id]");
  }
}
