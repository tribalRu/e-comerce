// GET /api/delivery-term?q=<индекс или город>&carrier=<опционально>
// Срок доставки для гостя из справочника orders (по областям/городам).
// Нет данных или orders недоступен - { found: false }.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { lookupDeliveryTerm } from "@/lib/delivery-lookup";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const querySchema = z.object({
  q: z.string().trim().min(2).max(120),
  carrier: z.enum(["post", "yandex", "ozon"]).optional(),
});

export async function GET(request: NextRequest): Promise<NextResponse> {
  const params = request.nextUrl.searchParams;
  const parsed = querySchema.safeParse({
    q: params.get("q") ?? "",
    carrier: params.get("carrier") || undefined,
  });
  if (!parsed.success) {
    return NextResponse.json(
      { found: false, error: "Укажите индекс или город (2-120 символов)" },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }
  const result = await lookupDeliveryTerm(parsed.data);
  return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
}
