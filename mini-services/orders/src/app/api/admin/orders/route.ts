// GET /api/admin/orders - список заказов для админки orders.
// Фильтры: ?status=<OrderStatus>&q=<номер|имя|телефон>&offset=<N>,
// ?count=1 - только число новых.
// Чтение: без проверки Origin (браузер не отправляет его на same-origin GET).

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isAdminRequest } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { isOrderStatus } from "@/lib/order-status";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Размер страницы: заказов могут быть тысячи, всё сразу не отдаём
const PAGE_SIZE = 200;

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
  const offsetRaw = Number(request.nextUrl.searchParams.get("offset") ?? 0);
  const offset = Number.isInteger(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0;

  // Лёгкий режим для бейджа: только число новых заказов
  if (request.nextUrl.searchParams.get("count") === "1") {
    const count = await db.order.count({ where: { status: "new" } });
    return NextResponse.json({ count }, { headers: { "cache-control": "no-store" } });
  }

  // Кандидаты без позиций: поиск должен видеть все заказы, а не первые 200.
  // Фильтрация q в JS: SQLite LIKE регистрозависим для кириллицы, а телефон
  // ищем и по цифрам без форматирования.
  const rows = await db.order.findMany({
    where: isOrderStatus(status) ? { status } : {},
    orderBy: { createdAt: "desc" },
    select: { id: true, number: true, customerName: true, phone: true },
  });
  const needle = q.toLowerCase();
  const digits = q.replace(/\D/g, "");
  const filtered = !q
    ? rows
    : rows.filter(
        (order) =>
          order.number.toLowerCase().includes(needle) ||
          order.customerName.toLowerCase().includes(needle) ||
          order.phone.toLowerCase().includes(needle) ||
          (digits !== "" && order.phone.replace(/\D/g, "").includes(digits)),
      );

  const pageIds = filtered.slice(offset, offset + PAGE_SIZE).map((row) => row.id);
  const page = await db.order.findMany({
    where: { id: { in: pageIds } },
    include: { items: true },
  });
  // findMany не сохраняет порядок in-списка - восстанавливаем его вручную
  const byId = new Map(page.map((order) => [order.id, order]));
  const orders = pageIds.flatMap((id) => byId.get(id) ?? []);

  return NextResponse.json(
    { orders, total: filtered.length, offset, pageSize: PAGE_SIZE },
    { headers: { "cache-control": "no-store" } },
  );
}
