// GET /api/admin/catalog-products — позиции каталога сайта для выпадающего
// выбора товара в новом заказе поставщику (прокси подписанного API сайта).

import { NextResponse, type NextRequest } from "next/server";
import { adminFailure, adminReadGuard, NO_STORE } from "@/lib/route-helpers";
import {
  CatalogServiceUnavailableError,
  fetchCatalogProducts,
} from "@/lib/catalog-products";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;

  try {
    const products = await fetchCatalogProducts();
    return NextResponse.json({ products }, NO_STORE);
  } catch (error) {
    if (error instanceof CatalogServiceUnavailableError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return adminFailure(error, "GET /api/admin/catalog-products");
  }
}
