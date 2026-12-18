// GET /api/account/orders - история заказов текущего покупателя.
//
// Заказы живут в отдельном сервисе orders (своя БД): сайт проксирует запрос
// с подписью и userId из сессии. Гостевые заказы сюда не попадают: у них нет
// владельца.

import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { fetchAccountOrders, OrdersUnavailableError } from "@/lib/orders-client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json({ error: "Требуется вход" }, { status: 401 });
  }

  try {
    const data = await fetchAccountOrders(session.user.id);
    return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof OrdersUnavailableError) {
      return NextResponse.json(
        { error: "История заказов временно недоступна" },
        { status: 502 },
      );
    }
    throw error;
  }
}
