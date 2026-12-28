// POST /api/admin/payment-accounts/[id]/transactions — операция по балансу:
// пополнение или корректировка (списание/начисление).

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminWriteGuard,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { createPaymentAccountTransaction } from "@/lib/payment-accounts";
import { createPaymentAccountTransactionSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(createPaymentAccountTransactionSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const transaction = await createPaymentAccountTransaction(id, validated.data);
    return NextResponse.json({ transaction }, { status: 201 });
  } catch (error) {
    return adminFailure(error, "POST /api/admin/payment-accounts/[id]/transactions");
  }
}
