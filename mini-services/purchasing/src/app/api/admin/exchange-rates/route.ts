// GET  /api/admin/exchange-rates — журнал курсов валют.
// POST /api/admin/exchange-rates — зафиксировать курс.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminReadGuard,
  adminWriteGuard,
  NO_STORE,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { createExchangeRate, listExchangeRates } from "@/lib/exchange-rates";
import {
  createExchangeRateSchema,
  exchangeRateSourceSchema,
} from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;

  const params = request.nextUrl.searchParams;
  const sourceRaw = params.get("source");
  let source: ReturnType<typeof exchangeRateSourceSchema.parse> | undefined;
  if (sourceRaw) {
    const parsed = exchangeRateSourceSchema.safeParse(sourceRaw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Неизвестный источник курса" }, { status: 400 });
    }
    source = parsed.data;
  }
  const limitRaw = Number(params.get("limit") ?? 200);

  try {
    const exchangeRates = await listExchangeRates({
      source,
      limit: Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
    });
    return NextResponse.json({ exchangeRates }, NO_STORE);
  } catch (error) {
    return adminFailure(error, "GET /api/admin/exchange-rates");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(createExchangeRateSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const exchangeRate = await createExchangeRate(validated.data);
    return NextResponse.json({ exchangeRate }, { status: 201 });
  } catch (error) {
    return adminFailure(error, "POST /api/admin/exchange-rates");
  }
}
