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
  type ServiceOrder,
} from "@/lib/orders-client";
import { orderAddressChangedEmail, sendEmail, senderAddress } from "@/lib/email";
import { lookupDeliveryInfo } from "@/lib/delivery-lookup";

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

  let addressText: string | null = null;
  let addressParts:
    | { region: string; city: string; street: string; line2: string; postalCode: string }
    | undefined;
  let delivery: "courier" | "pickup";
  let carrier: string | undefined;
  let pointId: string | null | undefined;
  let deliveryInfo = "";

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
    // Способ получения выбирает пользователь; по умолчанию - из адреса
    delivery =
      data.delivery ?? (address.method === "carrier" ? "courier" : "pickup");
    carrier = address.carrier;
    pointId = address.pointId || null;
    deliveryInfo = address.deliveryInfo;
  } else {
    const region = data.region ?? "";
    const city = data.city ?? "";
    const street = data.street ?? "";
    const line2 = data.line2 ?? "";
    const hasAddressInput = Boolean(region || city || street || line2);
    delivery = data.delivery ?? "courier";
    carrier = data.carrier ?? "";
    pointId = null;

    if (!hasAddressInput) {
      // Только смена способа (например, на самовывоз): адрес не трогаем
      if (delivery !== "pickup") {
        return NextResponse.json({ error: "Укажите адрес доставки" }, { status: 400 });
      }
      carrier = "";
    } else {
      addressText = [region, city, street, line2].filter(Boolean).join(", ");
      addressParts = { region, city, street, line2, postalCode: data.postalCode ?? "" };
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
  }

  // Снимок срока для заказа: из адреса, иначе из справочника по ТК и городу/индексу
  if (delivery === "courier" && carrier && !deliveryInfo && addressParts) {
    deliveryInfo = await lookupDeliveryInfo({
      carrier,
      city: addressParts.city,
      region: addressParts.region,
      postalCode: addressParts.postalCode,
    }).catch(() => "");
  }

  // Прежние условия доставки - для письма о смене. Недоступный список заказов
  // не должен мешать самой смене: письмо в этом случае просто не уйдёт.
  let previous: ServiceOrder | undefined;
  try {
    previous = (await fetchAccountOrders(userId)).orders.find(
      (order) => order.id === data.orderId,
    );
  } catch (error) {
    console.warn(
      "Не удалось прочитать заказ для письма о смене доставки:",
      error instanceof Error ? error.message : error,
    );
  }

  try {
    await updateOrderInOrders({
      orderId: data.orderId,
      userId,
      address: addressText,
      addressParts,
      delivery,
      carrier,
      deliveryInfo,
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

  // Письмо покупателю о новой доставке: best-effort, сбой почты не ломает смену
  if (previous?.email) {
    await sendEmail({
      to: previous.email,
      from: senderAddress("orders"),
      ...orderAddressChangedEmail({
        name: previous.customerName,
        order: { id: previous.id, number: previous.number, delivery, address: addressText },
        previousDelivery: previous.delivery,
      }),
    });
  }

  return NextResponse.json({ ok: true });
}
