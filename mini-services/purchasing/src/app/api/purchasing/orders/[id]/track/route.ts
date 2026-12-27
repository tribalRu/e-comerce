// POST /api/purchasing/orders/[id]/track — обновить отслеживание отправки заказа.

import { NextResponse, type NextRequest } from "next/server";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { trackOrderShipment } from "@/lib/shipments";
import { trackOrderSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(trackOrderSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const shipment = await trackOrderShipment(id, validated.data);
    return NextResponse.json({ shipment });
  } catch (error) {
    return internalFailure(error, "POST /api/purchasing/orders/[id]/track");
  }
}
