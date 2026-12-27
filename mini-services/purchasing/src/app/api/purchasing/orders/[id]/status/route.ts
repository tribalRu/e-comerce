// POST /api/purchasing/orders/[id]/status — обновить статус заказа поставщику.

import { NextResponse, type NextRequest } from "next/server";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { updatePurchaseOrderStatus } from "@/lib/purchase-orders";
import { updatePurchaseOrderStatusSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(updatePurchaseOrderStatusSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const order = await updatePurchaseOrderStatus(id, validated.data);
    return NextResponse.json({ order });
  } catch (error) {
    return internalFailure(error, "POST /api/purchasing/orders/[id]/status");
  }
}
