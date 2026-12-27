// GET  /api/purchasing/exchange-rates?source=freedom — журнал курсов.
// POST /api/purchasing/exchange-rates — зафиксировать курс (для freedom
//      применяется правило льготного первого пополнения месяца).

import { NextResponse, type NextRequest } from "next/server";
import { internalError } from "@/lib/internal-auth";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { createExchangeRate, listExchangeRates } from "@/lib/exchange-rates";
import {
  createExchangeRateSchema,
  exchangeRateSourceSchema,
} from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const params = request.nextUrl.searchParams;
  const sourceRaw = params.get("source");
  let source: ReturnType<typeof exchangeRateSourceSchema.parse> | undefined;
  if (sourceRaw) {
    const parsed = exchangeRateSourceSchema.safeParse(sourceRaw);
    if (!parsed.success) {
      return internalError(400, "INVALID_SOURCE", "Неизвестный источник курса");
    }
    source = parsed.data;
  }
  const limitRaw = Number(params.get("limit") ?? 200);

  try {
    const exchangeRates = await listExchangeRates({
      source,
      limit: Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
    });
    return NextResponse.json(
      { exchangeRates },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return internalFailure(error, "GET /api/purchasing/exchange-rates");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(createExchangeRateSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const exchangeRate = await createExchangeRate(validated.data);
    return NextResponse.json({ exchangeRate }, { status: 201 });
  } catch (error) {
    return internalFailure(error, "POST /api/purchasing/exchange-rates");
  }
}
