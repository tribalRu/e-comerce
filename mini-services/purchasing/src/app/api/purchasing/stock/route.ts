// GET  /api/purchasing/stock?productId=X&warehouseId=Y — наличие товара на складах.
//      Ответ: { productId, tracked, available, stocks: [...] } — им пользуется
//      сайт перед оформлением заказа (tracked=false — товар не учитывается).
// POST /api/purchasing/stock — настроить/обновить остаток на складе.

import { NextResponse, type NextRequest } from "next/server";
import { internalError } from "@/lib/internal-auth";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { configureStock, getStockSummary } from "@/lib/stock";
import { configureStockSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const productIdRaw = request.nextUrl.searchParams.get("productId");
  const productId = productIdRaw === null ? Number.NaN : Number(productIdRaw);
  if (!Number.isInteger(productId) || productId <= 0) {
    return internalError(400, "PRODUCT_REQUIRED", "Укажите productId");
  }
  const warehouseId = request.nextUrl.searchParams.get("warehouseId") ?? undefined;

  try {
    const summary = await getStockSummary({ productId, warehouseId });
    return NextResponse.json(summary, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return internalFailure(error, "GET /api/purchasing/stock");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(configureStockSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const stock = await configureStock(validated.data);
    return NextResponse.json({ stock });
  } catch (error) {
    return internalFailure(error, "POST /api/purchasing/stock");
  }
}
