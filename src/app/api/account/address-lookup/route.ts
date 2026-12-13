// POST /api/account/address-lookup - нормализует адрес через Яндекс Геокодер.
//
// Нужен форме адреса: виджет ПВЗ отдаёт только строку адреса, без региона
// и индекса, а для ручного оформления отправлений важны точные части.
//
// body { address: string } ->
//   { found: true, region, city, street, house, postalCode } | { found: false }

import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { isSameOrigin } from "@/lib/admin-auth";
import { geocodeYandexAddress } from "@/lib/yandex-geocoder";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Запрос отклонён: неверный Origin" }, { status: 403 });
  }
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return NextResponse.json({ error: "Требуется вход" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as
    | { address?: unknown; city?: unknown }
    | null;
  const address = typeof body?.address === "string" ? body.address.trim().slice(0, 400) : "";
  // Город из строки виджета помогает Геокодеру не уехать в другой регион
  const city = typeof body?.city === "string" ? body.city.trim().slice(0, 120) : "";
  if (address.length < 5) {
    return NextResponse.json({ error: "Ожидается { address }" }, { status: 400 });
  }
  // Без ключа форма работает как раньше - просто без уточнения
  if (!process.env.YANDEX_GEOCODER_API_KEY) {
    return NextResponse.json({ found: false, reason: "not-configured" });
  }

  try {
    const result = await geocodeYandexAddress(address, city);
    if (!result) return NextResponse.json({ found: false });
    return NextResponse.json({ found: true, ...result });
  } catch {
    // Уточнение необязательно: клиент оставит разобранную строку
    return NextResponse.json({ found: false, reason: "geocoder-error" });
  }
}
