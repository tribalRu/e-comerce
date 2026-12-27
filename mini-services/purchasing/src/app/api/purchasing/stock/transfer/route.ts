// POST /api/purchasing/stock/transfer — перемещение остатка между складами.

import { NextResponse, type NextRequest } from "next/server";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { transferStock } from "@/lib/stock";
import { transferStockSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(transferStockSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const result = await transferStock(validated.data);
    return NextResponse.json(result);
  } catch (error) {
    return internalFailure(error, "POST /api/purchasing/stock/transfer");
  }
}
