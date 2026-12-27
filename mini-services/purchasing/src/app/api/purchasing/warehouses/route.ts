// GET  /api/purchasing/warehouses — список складов.
// POST /api/purchasing/warehouses — создать склад.

import { NextResponse, type NextRequest } from "next/server";
import { createWarehouseSchema } from "@/lib/validation";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { createWarehouse, listWarehouses } from "@/lib/warehouses";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;
  try {
    return NextResponse.json(
      { warehouses: await listWarehouses() },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return internalFailure(error, "GET /api/purchasing/warehouses");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(createWarehouseSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const warehouse = await createWarehouse(validated.data);
    return NextResponse.json({ warehouse }, { status: 201 });
  } catch (error) {
    return internalFailure(error, "POST /api/purchasing/warehouses");
  }
}
