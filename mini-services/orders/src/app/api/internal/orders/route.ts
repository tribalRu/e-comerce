// Внутренний API заказов (HMAC, тот же контракт, что importer↔сайт).
//
// POST /api/internal/orders          - создать заказ (checkout сайта)
// GET  /api/internal/orders?userId=  - история заказов покупателя для ЛК
//
// Идемпотентность: idempotencyKey уникален, повтор запроса возвращает
// уже созданный заказ (двойной клик или повтор после таймаута).

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { nextOrderNumber } from "@/lib/order-number";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const itemSchema = z.object({
  productId: z.number().int().positive(),
  name: z.string().min(1).max(300),
  nameOriginal: z.string().max(300).default(""),
  sourceCodes: z.string().max(1000).default(""),
  price: z.number().int().min(0),
  image: z.string().max(500).default(""),
  quantity: z.number().int().positive(),
  withShipper: z.boolean().default(false),
  shipperFee: z.number().int().min(0).default(0),
  // Предоплата за единицу из каталога сайта
  prepaymentAmount: z.number().int().min(0).default(0),
});

const createSchema = z.object({
  idempotencyKey: z.string().min(8).max(100),
  userId: z.string().max(64).nullable().optional(),
  cartId: z.string().max(64).default(""),
  customerName: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(1).max(30),
  email: z.string().max(200).nullable().optional(),
  address: z.string().max(500).nullable().optional(),
  // Части адреса отдельно (address - готовая строка для показа)
  addressParts: z
    .object({
      region: z.string().max(200).default(""),
      city: z.string().max(200).default(""),
      street: z.string().max(200).default(""),
      line2: z.string().max(200).default(""),
      postalCode: z.string().max(10).default(""),
    })
    .optional(),
  pointId: z.string().max(64).nullable().optional(),
  // ТК: post | yandex | ozon (пусто - не выбрана)
  carrier: z.string().max(30).default(""),
  // Ожидаемый срок доставки на момент оформления
  deliveryInfo: z.string().trim().max(200).default(""),
  delivery: z.enum(["courier", "pickup"]),
  payment: z.enum(["card", "cash"]),
  comment: z.string().max(1000).nullable().optional(),
  total: z.number().int().min(0),
  items: z.array(itemSchema).min(1).max(100),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  const raw = await readInternalBody(request);
  if (!raw.ok) return raw.response;

  let json: unknown;
  try {
    json = JSON.parse(raw.body);
  } catch {
    return internalError(400, "INVALID_JSON", "Некорректный JSON");
  }
  const parsed = createSchema.safeParse(json);
  if (!parsed.success) {
    return internalError(400, "INVALID_BODY", "Неверное тело заказа");
  }
  const data = parsed.data;

  const itemsTotal = data.items.reduce(
    (sum, item) =>
      sum + item.price * item.quantity + (item.withShipper ? item.shipperFee * item.quantity : 0),
    0,
  );
  if (itemsTotal !== data.total) {
    return internalError(400, "TOTAL_MISMATCH", "Сумма заказа не совпадает с позициями");
  }

  // Повтор уже обработанного запроса: отдаём созданный заказ
  const existing = await db.order.findUnique({
    where: { idempotencyKey: data.idempotencyKey },
    include: { items: true },
  });
  if (existing) return NextResponse.json({ order: existing, repeated: true });

  // Предоплата заказа = сумма предоплат позиций (за единицу × количество)
  const prepaymentExpected = data.items.reduce(
    (sum, item) => sum + item.prepaymentAmount * item.quantity,
    0,
  );

  try {
    const order = await db.$transaction(async (tx) => {
      const number = await nextOrderNumber(tx);
      return tx.order.create({
        data: {
          userId: data.userId ?? null,
          number,
          cartId: data.cartId,
          customerName: data.customerName,
          phone: data.phone,
          email: data.email ?? null,
          address: data.address ?? null,
          addressRegion: data.addressParts?.region ?? "",
          addressCity: data.addressParts?.city ?? "",
          addressStreet: data.addressParts?.street ?? "",
          addressLine2: data.addressParts?.line2 ?? "",
          postalCode: data.addressParts?.postalCode ?? "",
          pointId: data.pointId ?? null,
          delivery: data.delivery,
          payment: data.payment,
          carrier: data.carrier,
          deliveryInfo: data.deliveryInfo,
          comment: data.comment ?? null,
          total: data.total,
          idempotencyKey: data.idempotencyKey,
          prepaymentExpected,
          items: { create: data.items },
        },
        include: { items: true },
      });
    });
    return NextResponse.json({ order }, { status: 201 });
  } catch (error) {
    // Гонка двух одинаковых запросов: второй упал на unique - отдаём первый
    const repeated = await db.order.findUnique({
      where: { idempotencyKey: data.idempotencyKey },
      include: { items: true },
    });
    if (repeated) return NextResponse.json({ order: repeated, repeated: true });
    console.error("POST /api/internal/orders:", error);
    return internalError(500, "INTERNAL_ERROR", "Не удалось создать заказ");
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const raw = await readInternalBody(request);
  if (!raw.ok) return raw.response;

  const userId = request.nextUrl.searchParams.get("userId");
  if (!userId) return internalError(400, "USER_REQUIRED", "Нужен userId");

  const takeRaw = Number(request.nextUrl.searchParams.get("take") ?? 50);
  const take = Number.isInteger(takeRaw) ? Math.min(Math.max(takeRaw, 1), 100) : 50;

  const orders = await db.order.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take,
    // Платежи нужны ЛК для раздела «Инвойс»
    include: { items: true, payments: { orderBy: { sequence: "asc" } } },
  });
  return NextResponse.json({ orders });
}
