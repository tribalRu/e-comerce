// GET /api/admin/payment-accounts/[id]/history — история операций инструмента:
// пополнения/корректировки баланса и оплаты заказов поставщикам.

import { NextResponse, type NextRequest } from "next/server";
import { adminFailure, adminReadGuard, NO_STORE } from "@/lib/route-helpers";
import { getPaymentAccountHistory } from "@/lib/payment-accounts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const account = await getPaymentAccountHistory(id);
    return NextResponse.json({ account }, NO_STORE);
  } catch (error) {
    return adminFailure(error, "GET /api/admin/payment-accounts/[id]/history");
  }
}
