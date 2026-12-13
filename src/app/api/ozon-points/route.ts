// Точки выдачи Ozon для карты в форме адреса.
//
// GET /api/ozon-points?cities=1      - города с количеством точек;
// GET /api/ozon-points?city=<город>  - точки города (для карты).
//
// Данные импортируются из официальной XLSX-выгрузки Ozon
// (scripts/import-ozon-points.ts); координаты - геокодер.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Больше маркеров Leaflet на один город всё равно не отрисует быстро
const MAX_POINTS = 2000;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const params = new URL(request.url).searchParams;

  if (params.get("cities") === "1") {
    const groups = await db.ozonPoint.groupBy({
      by: ["city"],
      where: { lat: { not: null } },
      _count: { _all: true },
    });
    // Сортировка в коде: groupBy + orderBy по агрегату в SQLite капризен
    const cities = groups
      .map((group) => ({ city: group.city, count: group._count._all }))
      .sort((left, right) => left.city.localeCompare(right.city, "ru"));
    return NextResponse.json({ cities });
  }

  const city = (params.get("city") ?? "").trim().slice(0, 120);
  if (!city) {
    return NextResponse.json({ error: "Укажите city или cities=1" }, { status: 400 });
  }

  const points = await db.ozonPoint.findMany({
    where: { city, lat: { not: null }, lon: { not: null } },
    orderBy: { technicalName: "asc" },
    take: MAX_POINTS,
    select: {
      id: true,
      technicalName: true,
      address: true,
      city: true,
      region: true,
      hours: true,
      lat: true,
      lon: true,
      approx: true,
    },
  });
  return NextResponse.json(
    { points },
    { headers: { "cache-control": "public, max-age=300" } },
  );
}
