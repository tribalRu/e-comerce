// GET  /api/purchasing/payment-accounts — справочник платёжных инструментов.
// POST /api/purchasing/payment-accounts — добавить инструмент.

import { NextResponse, type NextRequest } from "next/server";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { createPaymentAccount, listPaymentAccounts } from "@/lib/payment-accounts";
import { createPaymentAccountSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;
  try {
    return NextResponse.json(
      { accounts: await listPaymentAccounts() },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return internalFailure(error, "GET /api/purchasing/payment-accounts");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(createPaymentAccountSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const account = await createPaymentAccount(validated.data);
    return NextResponse.json({ account }, { status: 201 });
  } catch (error) {
    return internalFailure(error, "POST /api/purchasing/payment-accounts");
  }
}
