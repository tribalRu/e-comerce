// POST /api/admin/orders/[id]/payments — учесть оплату заказа поставщику.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminWriteGuard,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { recordOrderPayment } from "@/lib/purchase-orders";
import { recordPaymentSchema } from "@/lib/validation";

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
  const validated = validateAdmin(recordPaymentSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const result = await recordOrderPayment(id, validated.data);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return adminFailure(error, "POST /api/admin/orders/[id]/payments");
  }
}
