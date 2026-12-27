// POST /api/purchasing/orders/[id]/receive — приёмка заказа на склад:
// увеличивает остатки и фиксирует фактически полученное количество.

import { NextResponse, type NextRequest } from "next/server";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { receivePurchaseOrder } from "@/lib/purchase-orders";
import { receiveOrderSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(receiveOrderSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const order = await receivePurchaseOrder(id, validated.data);
    return NextResponse.json({ order });
  } catch (error) {
    return internalFailure(error, "POST /api/purchasing/orders/[id]/receive");
  }
}
