// /api/account/orders - заказы текущего покупателя.
//
// GET   - история заказов (прокси в сервис orders).
// PATCH - изменить доставку заказа из ЛК: адрес (сохранённый или новый),
//         ТК и способ получения. Разрешено, пока заказ не отгружен;
//         проверку владельца и статуса делает orders.
//
// Заказы живут в отдельном сервисе orders (своя БД): сайт подписывает
// запросы и не читает их таблицы.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { isSameOrigin } from "@/lib/admin-auth";
import {
  fetchAccountOrders,
  OrdersUnavailableError,
  updateOrderInOrders,
} from "@/lib/orders-client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function unavailable(): NextResponse {
  return NextResponse.json(
    { error: "История заказов временно недоступна" },
    { status: 502 },
  );
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json({ error: "Требуется вход" }, { status: 401 });
  }

  try {
    const data = await fetchAccountOrders(session.user.id);
    return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof OrdersUnavailableError) return unavailable();
    throw error;
  }
}

const updateSchema = z.object({
  orderId: z.string().min(1).max(64),
  // Сохранённый адрес из ЛК: способ получения, ТК и ПВЗ берутся из него
  addressId: z.number().int().optional(),
  delivery: z.enum(["courier", "pickup"]).optional(),
  carrier: z.enum(["", "post", "yandex", "ozon"]).optional(),
  region: z.string().trim().max(200).optional(),
  city: z.string().trim().max(200).optional(),
  street: z.string().trim().max(200).optional(),
  line2: z.string().trim().max(200).optional(),
  postalCode: z.string().trim().max(10).optional(),
});

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Запрос отклонён: неверный Origin" }, { status: 403 });
  }
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json({ error: "Требуется вход" }, { status: 401 });
  }
  const userId = session.user.id;

  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Неверные данные адреса" }, { status: 400 });
  }
  const data = parsed.data;

  let addressText: string | null;
  let addressParts: {
    region: string;
    city: string;
    street: string;
    line2: string;
    postalCode: string;
  };
  let delivery: "courier" | "pickup";
  let carrier: string;
  let pointId: string | null = null;

  if (data.addressId !== undefined) {
    const address = await db.address.findFirst({ where: { id: data.addressId, userId } });
    if (!address) {
      return NextResponse.json({ error: "Адрес не найден" }, { status: 404 });
    }
    addressText = address.text;
    addressParts = {
      region: address.region,
      city: address.city,
      street: address.street,
      line2: address.line2,
      postalCode: address.postalCode,
    };
    // Доставка через ТК - это курьерская доставка с выбранной компанией
    delivery = address.method === "carrier" ? "courier" : "pickup";
    carrier = address.carrier;
    pointId = address.pointId || null;
  } else {
    const region = data.region ?? "";
    const city = data.city ?? "";
    const street = data.street ?? "";
    const line2 = data.line2 ?? "";
    addressText = [region, city, street, line2].filter(Boolean).join(", ") || null;
    addressParts = { region, city, street, line2, postalCode: data.postalCode ?? "" };
    delivery = data.delivery ?? "courier";
    carrier = data.carrier ?? "";
    if (!addressText) {
      return NextResponse.json({ error: "Укажите адрес доставки" }, { status: 400 });
    }
    // Новый адрес сохраняется в «Адреса» покупателя
    await db.address.create({
      data: {
        userId,
        text: addressText,
        ...addressParts,
        method: carrier ? "carrier" : "pickup",
        carrier,
        phone: session.user.phone ?? "",
      },
    });
  }

  try {
    await updateOrderInOrders({
      orderId: data.orderId,
      userId,
      address: addressText,
      addressParts,
      delivery,
      carrier,
      pointId,
    });
  } catch (error) {
    if (error instanceof OrdersUnavailableError) {
      if (error.status === 409) {
        return NextResponse.json(
          { error: "Заказ уже отгружен или отменён — доставку не изменить" },
          { status: 409 },
        );
      }
      if (error.status === 404) {
        return NextResponse.json({ error: "Заказ не найден" }, { status: 404 });
      }
      return unavailable();
    }
    throw error;
  }

  return NextResponse.json({ ok: true });
}
