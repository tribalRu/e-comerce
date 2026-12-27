// POST /api/internal/address-suggest - подсказки области/города из Геосаджеста.
//
// Вызывает сервис orders (HMAC) для полей «Область» и «Город» справочника
// сроков доставки: ключ саджеста живёт на сайте. Без ключа или при
// недоступности сервиса - пустой список, поле остаётся обычным вводом.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { fetchPlaceSuggestions, type PlaceSuggestKind } from "@/lib/yandex-suggest";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const suggestSchema = z.object({
  query: z.string().trim().min(1).max(200),
  kind: z.enum(["region", "city"]),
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
  const parsed = suggestSchema.safeParse(json);
  if (!parsed.success) {
    return internalError(400, "INVALID_BODY", "Неверное тело запроса подсказок");
  }
  // Меньше двух символов - подсказки рано: экономим квоту саджеста
  if (parsed.data.query.length < 2) {
    return NextResponse.json(
      { suggestions: [] },
      { headers: { "cache-control": "no-store" } },
    );
  }

  const suggestions = await fetchPlaceSuggestions(
    parsed.data.query,
    parsed.data.kind as PlaceSuggestKind,
  );
  return NextResponse.json(
    { suggestions },
    { headers: { "cache-control": "no-store" } },
  );
}
