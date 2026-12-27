// POST /api/admin/orders/[id]/track — обновить отслеживание отправки заказа.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminWriteGuard,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { trackOrderShipment } from "@/lib/shipments";
import { trackOrderSchema } from "@/lib/validation";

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
  const validated = validateAdmin(trackOrderSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const shipment = await trackOrderShipment(id, validated.data);
    return NextResponse.json({ shipment });
  } catch (error) {
    return adminFailure(error, "POST /api/admin/orders/[id]/track");
  }
}
