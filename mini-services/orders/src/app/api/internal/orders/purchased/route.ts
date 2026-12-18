// GET /api/internal/orders/purchased?userId= - уникальные товары из заказов
// покупателя. Нужен сайту для отзывов: после выноса OrderItem из сайта
// проверка «товар куплен» и список «можно оценить» берут данные отсюда.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { internalError, readInternalBody } from "@/lib/internal-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = await readInternalBody(request);
  if (!raw.ok) return raw.response;

  const userId = request.nextUrl.searchParams.get("userId");
  if (!userId) return internalError(400, "USER_REQUIRED", "Нужен userId");

  const rows = await db.orderItem.findMany({
    where: { order: { userId } },
    select: { productId: true },
  });
  const productIds = [...new Set(rows.map((row) => row.productId))];
  return NextResponse.json({ productIds });
}
