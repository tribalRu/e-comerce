// PATCH /api/internal/orders/[id] - покупатель меняет доставку заказа из ЛК.
//
// Разрешено только владельцу заказа и пока заказ не отгружен и не отменён.
// Адрес приходит строкой для показа + частями; ТК и способ доставки - отдельно.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { internalError, readInternalBody } from "@/lib/internal-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Статусы, в которых заказ уже не изменить
const LOCKED_STATUSES = ["shipped", "delivered", "cancelled"];

const updateSchema = z.object({
  userId: z.string().min(1).max(64),
  address: z.string().max(500).nullable().optional(),
  addressParts: z
    .object({
      region: z.string().max(200).default(""),
      city: z.string().max(200).default(""),
      street: z.string().max(200).default(""),
      line2: z.string().max(200).default(""),
      postalCode: z.string().max(10).default(""),
    })
    .optional(),
  delivery: z.enum(["courier", "pickup"]).optional(),
  carrier: z.string().max(30).optional(),
  deliveryInfo: z.string().trim().max(200).optional(),
  pointId: z.string().max(64).nullable().optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const raw = await readInternalBody(request);
  if (!raw.ok) return raw.response;

  let json: unknown;
  try {
    json = JSON.parse(raw.body);
  } catch {
    return internalError(400, "INVALID_JSON", "Некорректный JSON");
  }
  const parsed = updateSchema.safeParse(json);
  if (!parsed.success) {
    return internalError(400, "INVALID_BODY", "Неверное тело");
  }

  const { id } = await params;
  const order = await db.order.findUnique({ where: { id } });
  // Чужой заказ не отличаем от несуществующего
  if (!order || order.userId !== parsed.data.userId) {
    return internalError(404, "NOT_FOUND", "Заказ не найден");
  }
  if (LOCKED_STATUSES.includes(order.status)) {
    return internalError(409, "ORDER_LOCKED", "Заказ уже отгружен или отменён");
  }

  const data = parsed.data;
  const updated = await db.order.update({
    where: { id },
    data: {
      ...(data.address !== undefined ? { address: data.address } : {}),
      ...(data.addressParts
        ? {
            addressRegion: data.addressParts.region,
            addressCity: data.addressParts.city,
            addressStreet: data.addressParts.street,
            addressLine2: data.addressParts.line2,
            postalCode: data.addressParts.postalCode,
          }
        : {}),
      ...(data.delivery !== undefined ? { delivery: data.delivery } : {}),
      ...(data.carrier !== undefined ? { carrier: data.carrier } : {}),
      ...(data.deliveryInfo !== undefined ? { deliveryInfo: data.deliveryInfo } : {}),
      ...(data.pointId !== undefined ? { pointId: data.pointId } : {}),
    },
    include: { items: true },
  });
  return NextResponse.json({ order: updated }, { headers: { "cache-control": "no-store" } });
}
