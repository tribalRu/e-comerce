// GET /api/internal/delivery-terms?city=&region=&carrier= - справочник сроков
// доставки для сайта (HMAC-подпись, как остальные внутренние API orders).

import { NextResponse, type NextRequest } from "next/server";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { isDeliveryCarrier, lookupDeliveryTerms } from "@/lib/delivery-terms";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = await readInternalBody(request);
  if (!raw.ok) return raw.response;

  const params = request.nextUrl.searchParams;
  const city = (params.get("city") ?? "").trim().slice(0, 200);
  const region = (params.get("region") ?? "").trim().slice(0, 200);
  const carrier = (params.get("carrier") ?? "").trim();
  if (!city) return internalError(400, "CITY_REQUIRED", "Нужен город");
  if (carrier && !isDeliveryCarrier(carrier)) {
    return internalError(400, "INVALID_CARRIER", "Неизвестная транспортная компания");
  }

  const terms = await lookupDeliveryTerms({ carrier, city, region });
  return NextResponse.json({ terms }, { headers: { "cache-control": "no-store" } });
}
