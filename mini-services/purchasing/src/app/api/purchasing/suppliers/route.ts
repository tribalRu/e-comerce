// GET  /api/purchasing/suppliers — список поставщиков.
// POST /api/purchasing/suppliers — создать поставщика (с адресами приёма).

import { NextResponse, type NextRequest } from "next/server";
import { createSupplierSchema } from "@/lib/validation";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { createSupplier, listSuppliers } from "@/lib/suppliers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;
  try {
    return NextResponse.json(
      { suppliers: await listSuppliers() },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return internalFailure(error, "GET /api/purchasing/suppliers");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(createSupplierSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const supplier = await createSupplier(validated.data);
    return NextResponse.json({ supplier }, { status: 201 });
  } catch (error) {
    return internalFailure(error, "POST /api/purchasing/suppliers");
  }
}
