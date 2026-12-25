// GET /api/account/address-suggest?query=... - подсказки города/улицы
// из Яндекс Геосаджеста для формы адреса в ЛК.
//
// Нужна сессия и тот же Origin (ключ саджеста не должен покидать сервер).
// Ключ YANDEX_SUGGEST_API_KEY не задан или сервис недоступен -
// отдаём пустой список: поля остаются обычным вводом.

import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { isSameOrigin } from "@/lib/admin-auth";
import { fetchAddressSuggestions } from "@/lib/yandex-suggest";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Запрос отклонён: неверный Origin" }, { status: 403 });
  }
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return NextResponse.json({ error: "Требуется вход" }, { status: 401 });

  const query = (request.nextUrl.searchParams.get("query") ?? "").trim().slice(0, 200);
  // Меньше двух символов - подсказки рано: экономим квоту саджеста
  if (query.length < 2) {
    return NextResponse.json({ suggestions: [] });
  }
  const suggestions = await fetchAddressSuggestions(query);
  return NextResponse.json({ suggestions }, { headers: { "cache-control": "private, no-store" } });
}
