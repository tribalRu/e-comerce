// GET  /api/admin/forwarders — список форвардеров.
// POST /api/admin/forwarders — создать форвардера.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminReadGuard,
  adminWriteGuard,
  NO_STORE,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { createForwarder, listForwarders } from "@/lib/forwarders";
import { createForwarderSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;
  try {
    return NextResponse.json({ forwarders: await listForwarders() }, NO_STORE);
  } catch (error) {
    return adminFailure(error, "GET /api/admin/forwarders");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(createForwarderSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const forwarder = await createForwarder(validated.data);
    return NextResponse.json({ forwarder }, { status: 201 });
  } catch (error) {
    return adminFailure(error, "POST /api/admin/forwarders");
  }
}
