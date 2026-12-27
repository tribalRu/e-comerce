// GET  /api/admin/orders — список заказов поставщику (фильтры status/supplierId).
// POST /api/admin/orders — создать заказ поставщику.

import { NextResponse, type NextRequest } from "next/server";
import {
  adminFailure,
  adminReadGuard,
  adminWriteGuard,
  NO_STORE,
  readAdminJson,
  validateAdmin,
} from "@/lib/route-helpers";
import { createPurchaseOrder, listPurchaseOrders } from "@/lib/purchase-orders";
import {
  createPurchaseOrderSchema,
  purchaseOrderStatusSchema,
} from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;

  const params = request.nextUrl.searchParams;
  const statusRaw = params.get("status");
  let status: ReturnType<typeof purchaseOrderStatusSchema.parse> | undefined;
  if (statusRaw) {
    const parsed = purchaseOrderStatusSchema.safeParse(statusRaw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Неверный статус заказа" }, { status: 400 });
    }
    status = parsed.data;
  }
  const limitRaw = Number(params.get("limit") ?? 200);

  try {
    const orders = await listPurchaseOrders({
      status,
      supplierId: params.get("supplierId") ?? undefined,
      userId: params.get("userId") ?? undefined,
      orderNumber: params.get("orderNumber") ?? undefined,
      limit: Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : undefined,
    });
    return NextResponse.json({ orders }, NO_STORE);
  } catch (error) {
    return adminFailure(error, "GET /api/admin/orders");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = adminWriteGuard(request);
  if (denied) return denied;

  const raw = await readAdminJson(request);
  if (!raw.ok) return raw.response;
  const validated = validateAdmin(createPurchaseOrderSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const result = await createPurchaseOrder(validated.data);
    return NextResponse.json(
      { order: result.order, repeated: result.repeated },
      { status: result.repeated ? 200 : 201 },
    );
  } catch (error) {
    return adminFailure(error, "POST /api/admin/orders");
  }
}
