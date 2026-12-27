// GET  /api/admin/warehouses — список складов.
// POST /api/admin/warehouses — создать склад.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminReadGuard,
  adminWriteGuard,
  NO_STORE,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { createWarehouse, listWarehouses } from "@/lib/warehouses";
import { createWarehouseSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;
  try {
    return NextResponse.json({ warehouses: await listWarehouses() }, NO_STORE);
  } catch (error) {
    return adminFailure(error, "GET /api/admin/warehouses");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(createWarehouseSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const warehouse = await createWarehouse(validated.data);
    return NextResponse.json({ warehouse }, { status: 201 });
  } catch (error) {
    return adminFailure(error, "POST /api/admin/warehouses");
  }
}
