// GET /api/admin/orders/[id] — детали заказа поставщику для админки.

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
  deletePurchaseOrder,
  getPurchaseOrder,
  updatePurchaseOrder,
} from "@/lib/purchase-orders";
import { updatePurchaseOrderSchema } from "@/lib/validation";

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
    const order = await getPurchaseOrder(id);
    return NextResponse.json({ order }, NO_STORE);
  } catch (error) {
    return adminFailure(error, "GET /api/admin/orders/[id]");
  }
}


export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(updatePurchaseOrderSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const { id } = await context.params;
    const order = await updatePurchaseOrder(id, validated.data);
    return NextResponse.json({ order });
  } catch (error) {
    return adminFailure(error, "PUT /api/admin/orders/[id]");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    await deletePurchaseOrder(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return adminFailure(error, "DELETE /api/admin/orders/[id]");
  }
}
