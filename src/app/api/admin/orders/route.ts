// GET /api/admin/orders - список заказов для админки.
// Фильтры: ?status=<OrderStatus>&q=<номер|имя|телефон>.
// Только для администратора (cookie km_admin, см. admin-auth.ts).

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { isOrderStatus } from "@/lib/order-status";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const status = request.nextUrl.searchParams.get("status");
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";

  const orders = await db.order.findMany({
    where: {
      ...(isOrderStatus(status) ? { status } : {}),
      ...(q
        ? {
            OR: [
              { number: { contains: q } },
              { customerName: { contains: q } },
              { phone: { contains: q } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { items: true },
  });

  return NextResponse.json({ orders }, { headers: { "cache-control": "no-store" } });
}
