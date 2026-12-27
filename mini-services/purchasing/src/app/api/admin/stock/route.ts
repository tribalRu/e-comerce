// GET  /api/admin/stock — остатки: без productId — список { stocks },
//      с productId — сводка по товару; ?transactions=1 — журнал транзакций.
// POST /api/admin/stock — настроить остаток на складе.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminReadGuard,
  adminWriteGuard,
  NO_STORE,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import {
  configureStock,
  getStockSummary,
  listStock,
  listStockTransactions,
} from "@/lib/stock";
import { configureStockSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;

  const params = request.nextUrl.searchParams;
  const productIdRaw = params.get("productId");
  const productId = productIdRaw === null ? undefined : Number(productIdRaw);
  if (productId !== undefined && (!Number.isInteger(productId) || productId <= 0)) {
    return NextResponse.json({ error: "Неверный productId" }, { status: 400 });
  }
  const warehouseId = params.get("warehouseId") ?? undefined;
  const limitRaw = Number(params.get("limit") ?? 100);

  try {
    if (params.get("transactions") === "1") {
      const transactions = await listStockTransactions({
        productId,
        warehouseId,
        limit: Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
      });
      return NextResponse.json({ transactions }, NO_STORE);
    }
    if (productId !== undefined) {
      return NextResponse.json(
        await getStockSummary({ productId, warehouseId }),
        NO_STORE,
      );
    }
    return NextResponse.json(
      { stocks: await listStock({ warehouseId }) },
      NO_STORE,
    );
  } catch (error) {
    return adminFailure(error, "GET /api/admin/stock");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(configureStockSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const stock = await configureStock(validated.data);
    return NextResponse.json({ stock });
  } catch (error) {
    return adminFailure(error, "POST /api/admin/stock");
  }
}
