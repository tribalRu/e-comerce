// GET /api/account/address-suggest?query=... - подсказки города/улицы
// из Яндекс Геосаджеста для формы адреса в ЛК.
//
// Нужна сессия; ключ YANDEX_SUGGEST_API_KEY не покидает сервер.
// Без ключа или при недоступности сервиса - пустой список: поля остаются
// обычным вводом. Origin не проверяем: браузер не шлёт его на same-origin
// GET, а чтение без побочных эффектов к CSRF не относится (как и
// GET /api/account/addresses).

import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { fetchAddressSuggestions } from "@/lib/yandex-suggest";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return NextResponse.json({ error: "Требуется вход" }, { status: 401 });

  const query = (request.nextUrl.searchParams.get("query") ?? "").trim().slice(0, 200);
  // Меньше двух символов - подсказки рано: экономим квоту саджеста
  if (query.length < 2) {
    return NextResponse.json({ suggestions: [] });
  }
  // city - только населённые пункты (без областей и республик), street - адреса
  const kind = request.nextUrl.searchParams.get("kind") === "city" ? "city" : "street";
  const suggestions = await fetchAddressSuggestions(query, kind);
  return NextResponse.json({ suggestions }, { headers: { "cache-control": "private, no-store" } });
}
