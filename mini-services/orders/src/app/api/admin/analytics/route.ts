// GET /api/admin/analytics - аналитика заказов для админки orders.
//
//   items        - все заказанные позиции, сгруппированные по товару
//                  (EN-название, суммарное количество), по алфавиту;
//   destinations - куда доставлялись заказы: место (город/регион) с числом
//                  заказов и координатами от геокодера сайта.
//
// Заказы в статусах «Отменён» и «Доставлен» в аналитике не участвуют.
// Геокодирование мягкое: сайт недоступен - место остаётся без координат.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isAdminRequest } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { geocodeViaSite } from "@/lib/site-client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Статусы, заказы в которых не участвуют в аналитике
const EXCLUDED_STATUSES = ["cancelled", "delivered"];
// Геокодер платный и медленный: не больше N новых адресов за запрос
const MAX_GEOCODES_PER_REQUEST = 25;
const UNKNOWN_PLACE = "Адрес не указан";
// Самовывоз - это магазин в Москве: в географии считается как Москва
const PICKUP_CITY = "Москва";

interface Destination {
  place: string;
  region: string;
  count: number;
  lat: number | null;
  lon: number | null;
}

// Кэш координат между запросами страницы.
// shortcut: кэш в памяти процесса, после рестарта адреса геокодируются заново.
const geocodeCache = new Map<string, { lat: number; lon: number }>();

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isAdminAllowed(request)) return publicEdgeNotFound();
  if (!isAdminRequest(request)) {
    return NextResponse.json(
      { error: "Требуется авторизация администратора" },
      { status: 401 },
    );
  }

  const orders = await db.order.findMany({
    where: { status: { notIn: EXCLUDED_STATUSES } },
    select: {
      delivery: true,
      addressCity: true,
      addressRegion: true,
      items: { select: { productId: true, name: true, nameOriginal: true, quantity: true } },
    },
  });

  // Позиции: один товар - одна строка, количество суммируется по заказам
  const positions = new Map<number, { name: string; original: boolean; quantity: number }>();
  const places = new Map<string, Destination>();

  for (const order of orders) {
    for (const item of order.items) {
      const original = Boolean(item.nameOriginal);
      const name = item.nameOriginal || item.name;
      const current = positions.get(item.productId);
      if (!current) {
        positions.set(item.productId, { name, original, quantity: item.quantity });
      } else {
        current.quantity += item.quantity;
        if (original && !current.original) {
          current.name = name;
          current.original = true;
        }
      }
    }

    // Самовывоз - магазин в Москве, поэтому он входит в московскую точку
    const city = order.delivery === "pickup" ? PICKUP_CITY : order.addressCity.trim();
    const region = order.delivery === "pickup" ? "" : order.addressRegion.trim();
    const place = city || region || UNKNOWN_PLACE;
    // Ключ - только место: один город не должен двоиться из-за региона
    const key = place.toLowerCase();
    const current = places.get(key);
    if (current) {
      current.count += 1;
      if (!current.region && region) current.region = region;
    } else {
      places.set(key, { place, region, count: 1, lat: null, lon: null });
    }
  }

  // Координаты мест: из кэша или у геокодера сайта (ошибки - без точки)
  let budget = MAX_GEOCODES_PER_REQUEST;
  for (const destination of places.values()) {
    const key = `${destination.place}|${destination.region}`.toLowerCase();
    const cached = geocodeCache.get(key);
    if (cached) {
      destination.lat = cached.lat;
      destination.lon = cached.lon;
      continue;
    }
    if (budget <= 0 || destination.place === UNKNOWN_PLACE) continue;
    budget -= 1;
    const query =
      destination.region && destination.region !== destination.place
        ? `${destination.place}, ${destination.region}`
        : destination.place;
    const coordinates = await geocodeViaSite(query, destination.place);
    if (coordinates) {
      geocodeCache.set(key, coordinates);
      destination.lat = coordinates.lat;
      destination.lon = coordinates.lon;
    }
  }

  const items = [...positions.entries()]
    .map(([productId, value]) => ({ productId, name: value.name, quantity: value.quantity }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const destinations = [...places.values()].sort(
    (a, b) => b.count - a.count || (a.place < b.place ? -1 : a.place > b.place ? 1 : 0),
  );

  return NextResponse.json(
    { items, destinations },
    { headers: { "cache-control": "no-store" } },
  );
}
