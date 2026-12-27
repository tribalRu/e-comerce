// POST /api/internal/geocode - координаты адреса через Яндекс Геокодер.
//
// Вызывает сервис orders (HMAC) для отметок доставки на карте аналитики:
// ключ геокодера и подпись запросов живут на сайте. Геокодер не нашёл адрес -
// 200 { found: false }; ключ не настроен - 503, ошибка сервиса - 502. В любом
// неуспешном случае orders просто не рисует точку, аналитика не ломается.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { geocodeYandexAddress } from "@/lib/yandex-geocoder";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const geocodeSchema = z.object({
  query: z.string().trim().min(1).max(300),
  // Город из адреса заказа: отсекает чужие совпадения по улице
  cityHint: z.string().trim().max(100).default(""),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  const raw = await readInternalBody(request);
  if (!raw.ok) return raw.response;

  let json: unknown;
  try {
    json = JSON.parse(raw.body);
  } catch {
    return internalError(400, "INVALID_JSON", "Некорректный JSON");
  }
  const parsed = geocodeSchema.safeParse(json);
  if (!parsed.success) {
    return internalError(400, "INVALID_BODY", "Неверное тело запроса геокодирования");
  }
  if (!process.env.YANDEX_GEOCODER_API_KEY) {
    return internalError(503, "GEOCODER_UNAVAILABLE", "Геокодер не настроен");
  }

  try {
    const result = await geocodeYandexAddress(parsed.data.query, parsed.data.cityHint);
    if (!result) {
      return NextResponse.json(
        { found: false },
        { headers: { "cache-control": "no-store" } },
      );
    }
    return NextResponse.json(
      {
        found: true,
        lat: result.lat,
        lon: result.lon,
        city: result.city,
        region: result.region,
        regionOptions: result.regionOptions,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return internalError(502, "GEOCODER_ERROR", "Геокодер недоступен");
  }
}
