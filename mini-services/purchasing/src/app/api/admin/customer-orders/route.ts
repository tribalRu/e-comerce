// GET /api/admin/customer-orders — сводка позиций из заказов покупателей
// для подраздела «Заказы покупателей» в управлении закупками.

import { NextResponse, type NextRequest } from "next/server";
import { adminReadGuard, adminFailure, NO_STORE } from "@/lib/route-helpers";
import {
  fetchCustomerOrderPositions,
  OrdersServiceUnavailableError,
} from "@/lib/customer-orders";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;
  try {
    const items = await fetchCustomerOrderPositions();
    return NextResponse.json({ items }, NO_STORE);
  } catch (error) {
    if (error instanceof OrdersServiceUnavailableError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return adminFailure(error, "GET /api/admin/customer-orders");
  }
}
