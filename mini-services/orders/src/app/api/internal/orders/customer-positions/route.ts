// GET /api/internal/orders/customer-positions — сводка позиций из заказов
// покупателей для сервиса закупок (HMAC-запрос, без cookie).

import { NextResponse, type NextRequest } from "next/server";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { listCustomerOrderPositions } from "@/lib/customer-order-positions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = await readInternalBody(request);
  if (!raw.ok) return raw.response;

  try {
    const items = await listCustomerOrderPositions();
    return NextResponse.json(
      { items },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("GET /api/internal/orders/customer-positions:", error);
    return internalError(
      500,
      "INTERNAL_ERROR",
      "Не удалось получить позиции заказов покупателей",
    );
  }
}
