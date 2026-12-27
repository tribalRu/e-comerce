// POST /api/purchasing/orders — создать заказ поставщику.
// GET  /api/purchasing/orders?userId=X&status=draft&supplierId=Y&orderNumber=Z
//      — история заказов (фильтры опциональны).

import { NextResponse, type NextRequest } from "next/server";
import { internalError } from "@/lib/internal-auth";
import {
  internalFailure,
  readSignedJson,
  validateInternal,
} from "@/lib/route-helpers";
import { createPurchaseOrder, listPurchaseOrders } from "@/lib/purchase-orders";
import {
  createPurchaseOrderSchema,
  purchaseOrderStatusSchema,
} from "@/lib/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const params = request.nextUrl.searchParams;
  const statusRaw = params.get("status");
  let status: ReturnType<typeof purchaseOrderStatusSchema.parse> | undefined;
  if (statusRaw) {
    const parsed = purchaseOrderStatusSchema.safeParse(statusRaw);
    if (!parsed.success) {
      return internalError(400, "INVALID_STATUS", "Неверный статус заказа");
    }
    status = parsed.data;
  }
  const limitRaw = Number(params.get("limit") ?? 200);
  const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : undefined;

  try {
    const orders = await listPurchaseOrders({
      status,
      supplierId: params.get("supplierId") ?? undefined,
      userId: params.get("userId") ?? undefined,
      orderNumber: params.get("orderNumber") ?? undefined,
      limit,
    });
    return NextResponse.json({ orders }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return internalFailure(error, "GET /api/purchasing/orders");
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const raw = await readSignedJson(request);
  if (!raw.ok) return raw.response;

  const validated = validateInternal(createPurchaseOrderSchema, raw.json);
  if (!validated.ok) return validated.response;

  try {
    const result = await createPurchaseOrder(validated.data);
    return NextResponse.json(
      { order: result.order, repeated: result.repeated },
      { status: result.repeated ? 200 : 201 },
    );
  } catch (error) {
    return internalFailure(error, "POST /api/purchasing/orders");
  }
}
