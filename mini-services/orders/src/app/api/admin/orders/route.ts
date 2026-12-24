// GET /api/admin/orders - список заказов для админки orders.
// Фильтры: ?status=<OrderStatus>&q=<номер|имя|телефон>&productIds=<id,id>
//   &delivery=<courier|pickup>&carrier=<post|yandex|ozon>&offset=<N>.
// ?count=1 - только число новых; ?products=1 - товары из позиций заказов.
// Чтение: без проверки Origin (браузер не отправляет его на same-origin GET).

import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { isAdminRequest } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { isOrderStatus } from "@/lib/order-status";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Размер страницы: заказов могут быть тысячи, всё сразу не отдаём
const PAGE_SIZE = 200;
const CARRIERS = ["post", "yandex", "ozon"] as const;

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
  // productIds=1,2,3 - заказы с любым из выбранных товаров
  const productIds = (request.nextUrl.searchParams.get("productIds") ?? "")
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);
  const delivery = request.nextUrl.searchParams.get("delivery");
  const carrier = request.nextUrl.searchParams.get("carrier") ?? "";

  // Лёгкий режим для бейджа: только число новых заказов
  if (request.nextUrl.searchParams.get("count") === "1") {
    const count = await db.order.count({ where: { status: "new" } });
    return NextResponse.json({ count }, { headers: { "cache-control": "no-store" } });
  }

  // Справочник товаров для фильтра: distinct по productId. EN-название
  // приоритетнее: RU-название нужно только витрине сайта.
  if (request.nextUrl.searchParams.get("products") === "1") {
    const items = await db.orderItem.findMany({
      select: { productId: true, name: true, nameOriginal: true },
    });
    const best = new Map<number, { name: string; original: boolean }>();
    for (const item of items) {
      const original = Boolean(item.nameOriginal);
      const current = best.get(item.productId);
      if (!current || (original && !current.original)) {
        best.set(item.productId, { name: item.nameOriginal || item.name, original });
      }
    }
    const products = [...best.entries()]
      .map(([id, value]) => ({ productId: id, name: value.name }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return NextResponse.json({ products }, { headers: { "cache-control": "no-store" } });
  }

  const where: Prisma.OrderWhereInput = {};
  if (isOrderStatus(status)) where.status = status;
  // Глаз в списке: скрыть отменённые при выбранном «все статусы»/другом статусе
  if (request.nextUrl.searchParams.get("hideCancelled") === "1" && !where.status) {
    where.status = { not: "cancelled" };
  }
  if (delivery === "courier" || delivery === "pickup") where.delivery = delivery;
  if ((CARRIERS as readonly string[]).includes(carrier)) where.carrier = carrier;
  if (productIds.length > 0) where.items = { some: { productId: { in: productIds } } };

  // Кандидаты без позиций: поиск должен видеть все заказы, а не первые 200.
  // Фильтрация q в JS: SQLite LIKE регистрозависим для кириллицы, а телефон
  // ищем и по цифрам без форматирования.
  const rows = await db.order.findMany({
    where,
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

  // Покупатели товара считаются по товару целиком (остальные фильтры не
  // влияют): покупатель = телефон, иначе userId, иначе сам заказ.
  let buyersCount: number | null = null;
  let productOrdersCount: number | null = null;
  if (productIds.length > 0) {
    const productOrders = await db.order.findMany({
      where: { items: { some: { productId: { in: productIds } } } },
      select: { id: true, phone: true, userId: true },
    });
    buyersCount = new Set(
      productOrders.map((order) => {
        const phone = order.phone.replace(/\D/g, "");
        if (phone) return `phone:${phone}`;
        if (order.userId) return `user:${order.userId}`;
        return `order:${order.id}`;
      }),
    ).size;
    productOrdersCount = productOrders.length;
  }

  return NextResponse.json(
    {
      orders,
      total: filtered.length,
      offset,
      pageSize: PAGE_SIZE,
      buyersCount,
      productOrdersCount,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
