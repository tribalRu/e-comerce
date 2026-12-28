// GET  /api/admin/payment-accounts — платёжные инструменты.
// POST /api/admin/payment-accounts — добавить инструмент.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminReadGuard,
  adminWriteGuard,
  NO_STORE,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import {
  createPaymentAccount,
  listPaymentAccountsWithTransactions,
} from "@/lib/payment-accounts";
import { createPaymentAccountSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;
  try {
    return NextResponse.json(
      { accounts: await listPaymentAccountsWithTransactions() },
      NO_STORE,
    );
  } catch (error) {
    return adminFailure(error, "GET /api/admin/payment-accounts");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(createPaymentAccountSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const account = await createPaymentAccount(validated.data);
    return NextResponse.json({ account }, { status: 201 });
  } catch (error) {
    return adminFailure(error, "POST /api/admin/payment-accounts");
  }
}
