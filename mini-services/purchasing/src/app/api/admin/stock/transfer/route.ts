// POST /api/admin/stock/transfer — перемещение остатка между складами.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminWriteGuard,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { transferStock } from "@/lib/stock";
import { transferStockSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(transferStockSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    return NextResponse.json(await transferStock(validated.data));
  } catch (error) {
    return adminFailure(error, "POST /api/admin/stock/transfer");
  }
}
