// GET  /api/admin/suppliers — список поставщиков для админки.
// POST /api/admin/suppliers — создать поставщика.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminReadGuard,
  adminWriteGuard,
  NO_STORE,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { createSupplier, listSuppliers } from "@/lib/suppliers";
import { createSupplierSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;
  try {
    return NextResponse.json({ suppliers: await listSuppliers() }, NO_STORE);
  } catch (error) {
    return adminFailure(error, "GET /api/admin/suppliers");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(createSupplierSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const supplier = await createSupplier(validated.data);
    return NextResponse.json({ supplier }, { status: 201 });
  } catch (error) {
    return adminFailure(error, "POST /api/admin/suppliers");
  }
}
