// GET  /api/purchasing/forwarders — список форвардеров.
// POST /api/purchasing/forwarders — создать форвардера.

import { NextResponse, type NextRequest } from "next/server";
import { createForwarderSchema } from "@/lib/validation";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { createForwarder, listForwarders } from "@/lib/forwarders";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;
  try {
    return NextResponse.json(
      { forwarders: await listForwarders() },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return internalFailure(error, "GET /api/purchasing/forwarders");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(createForwarderSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const forwarder = await createForwarder({
      ...validated.data,
      addresses: validated.data.addresses,
    });
    return NextResponse.json({ forwarder }, { status: 201 });
  } catch (error) {
    return internalFailure(error, "POST /api/purchasing/forwarders");
  }
}
