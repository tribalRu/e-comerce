// GET /api/account/orders - история заказов текущего покупателя.
//
// Заказы привязываются к аккаунту при оформлении (Order.userId из сессии).
// Гостевые заказы сюда не попадают: у них нет владельца.

import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json({ error: "Требуется вход" }, { status: 401 });
  }

  const orders = await db.order.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      number: true,
      total: true,
      status: true,
      delivery: true,
      createdAt: true,
      items: {
        select: {
          name: true,
          quantity: true,
          price: true,
          image: true,
          withShipper: true,
          shipperFee: true,
        },
      },
    },
  });

  return NextResponse.json({ orders }, { headers: { "cache-control": "no-store" } });
}
