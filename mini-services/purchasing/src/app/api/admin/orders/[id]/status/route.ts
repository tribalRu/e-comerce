// POST /api/admin/orders/[id]/status — обновить статус заказа поставщику.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminWriteGuard,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { updatePurchaseOrderStatus } from "@/lib/purchase-orders";
import { updatePurchaseOrderStatusSchema } from "@/lib/validation";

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
  const validated = validateAdmin(updatePurchaseOrderStatusSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const order = await updatePurchaseOrderStatus(id, validated.data);
    return NextResponse.json({ order });
  } catch (error) {
    return adminFailure(error, "POST /api/admin/orders/[id]/status");
  }
}
