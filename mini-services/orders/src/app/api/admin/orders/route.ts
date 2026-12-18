// GET /api/admin/orders - список заказов для админки orders.
// Фильтры: ?status=<OrderStatus>&q=<номер|имя|телефон>, ?count=1 - только число новых.
// Чтение: без проверки Origin (браузер не отправляет его на same-origin GET).

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isAdminRequest } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { isOrderStatus } from "@/lib/order-status";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isAdminAllowed(request)) return publicEdgeNotFound();
  if (!isAdminRequest(request)) {
    return NextResponse.json(
      { error: "Требуется авторизация администратора" },
      { status: 401 },
    );
  }

  const status = request.nextUrl.searchParams.get("status");
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";

  // Лёгкий режим для бейджа: только число новых заказов
  if (request.nextUrl.searchParams.get("count") === "1") {
    const count = await db.order.count({ where: { status: "new" } });
    return NextResponse.json({ count }, { headers: { "cache-control": "no-store" } });
  }

  const rows = await db.order.findMany({
    where: isOrderStatus(status) ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { items: true },
  });

  // Поиск в JS: SQLite LIKE регистрозависим для кириллицы, а телефон ищем
  // и по цифрам без форматирования.
  const needle = q.toLowerCase();
  const digits = q.replace(/\D/g, "");
  const orders = !q
    ? rows
    : rows.filter(
        (order) =>
          order.number.toLowerCase().includes(needle) ||
          order.customerName.toLowerCase().includes(needle) ||
          order.phone.toLowerCase().includes(needle) ||
          (digits !== "" && order.phone.replace(/\D/g, "").includes(digits)),
      );

  return NextResponse.json({ orders }, { headers: { "cache-control": "no-store" } });
}
