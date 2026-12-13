// Адреса доставки покупателя в личном кабинете.
//
// GET    /api/account/addresses         - список адресов (нужна сессия);
// POST   /api/account/addresses         - { label?, text } добавить;
// PATCH  /api/account/addresses         - { id } сделать основным
//                                        или { id, ...поля } изменить адрес;
// DELETE /api/account/addresses         - { id } удалить свой адрес.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { isSameOrigin } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CARRIERS = ["post", "yandex", "ozon"] as const;

const addressFieldsSchema = z.object({
  label: z.string().trim().max(40).optional(),
  // Адрес именно для доставки: адрес доставки или ПВЗ/отделение
  text: z.string().trim().min(5).max(300),
  method: z.enum(["pickup", "carrier"]).optional(),
  carrier: z.enum(CARRIERS).optional(),
  // id ПВЗ/отделения из виджета перевозчика
  pointId: z.string().trim().max(64).optional(),
  // Срок доставки ТК (из виджета), показываем позже в корзине/шапке
  deliveryInfo: z.string().trim().max(200).optional(),
  // Сделать адрес основным (единственным с флагом у покупателя)
  isDefault: z.boolean().optional(),
  // Получатель: ФИО для доставки
  recipient: z.string().trim().max(120).optional(),
  // Телефон получателя (обязателен для Яндекс/Ozon)
  phone: z.string().trim().max(20).optional(),
  // Почтовый индекс (обязателен для Почты России)
  postalCode: z.string().trim().max(10).optional(),
});

// Обязательные поля зависят от перевозчика: Почта - ФИО и индекс,
// Яндекс/Ozon - телефон; для самовывоза дополнительных полей нет.
function addressRequirementError(value: {
  method: string;
  carrier: string;
  recipient: string;
  phone: string;
  postalCode: string;
}): string | null {
  if (value.method !== "carrier") return null;
  if (value.carrier === "post") {
    if (!value.recipient) return "Укажите ФИО получателя";
    if (!/^\d{6}$/.test(value.postalCode)) return "Укажите индекс (6 цифр)";
    return null;
  }
  if (value.carrier === "yandex" || value.carrier === "ozon") {
    if (!value.phone) return "Укажите номер телефона";
    if (value.phone.replace(/\D/g, "").length < 10) {
      return "Укажите корректный номер телефона";
    }
  }
  return null;
}

const addressSchema = addressFieldsSchema
  .extend({ method: z.enum(["pickup", "carrier"]).default("pickup") })
  .refine(
    (value) => value.method !== "carrier" || value.carrier !== undefined,
    { message: "Выберите транспортную компанию", path: ["carrier"] },
  );

// Правка: id + любые поля адреса (без id - прежнее «сделать основным»).
const addressUpdateSchema = z
  .object({ id: z.number().int() })
  .and(addressFieldsSchema.partial())
  .refine(
    (value) =>
      value.method === undefined ||
      value.method !== "carrier" ||
      value.carrier !== undefined,
    { message: "Выберите транспортную компанию", path: ["carrier"] },
  );

async function currentUserId(request: Request): Promise<string | null> {
  const session = await auth.api.getSession({ headers: request.headers });
  return session?.user.id ?? null;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const userId = await currentUserId(request);
  if (!userId) return NextResponse.json({ error: "Требуется вход" }, { status: 401 });

  const addresses = await db.address.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { id: true, label: true, text: true, method: true, carrier: true, pointId: true, deliveryInfo: true, isDefault: true, recipient: true, phone: true, postalCode: true, createdAt: true },
  });
  return NextResponse.json({ addresses }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Запрос отклонён: неверный Origin" }, { status: 403 });
  }
  const userId = await currentUserId(request);
  if (!userId) return NextResponse.json({ error: "Требуется вход" }, { status: 401 });

  const parsed = addressSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Ожидается { label?, text }" }, { status: 400 });
  }
  const requirementError = addressRequirementError({
    method: parsed.data.method,
    carrier: parsed.data.carrier ?? "",
    recipient: parsed.data.recipient ?? "",
    phone: parsed.data.phone ?? "",
    postalCode: parsed.data.postalCode ?? "",
  });
  if (requirementError) {
    return NextResponse.json({ error: requirementError }, { status: 400 });
  }

  const address = await db.$transaction(async (tx) => {
    // Основной адрес ровно один: у остальных флаг снимается
    if (parsed.data.isDefault) {
      await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
    }
    return tx.address.create({
    data: {
      userId,
      label: parsed.data.label ?? "",
      text: parsed.data.text,
      method: parsed.data.method,
      // Перевозчик хранится только для доставки ТК
      carrier: parsed.data.method === "carrier" ? (parsed.data.carrier ?? "") : "",
      pointId: parsed.data.method === "carrier" ? (parsed.data.pointId ?? "") : "",
      deliveryInfo: parsed.data.method === "carrier" ? (parsed.data.deliveryInfo ?? "") : "",
      isDefault: parsed.data.isDefault ?? false,
      recipient: parsed.data.recipient ?? "",
      phone: parsed.data.phone ?? "",
      postalCode: parsed.data.postalCode ?? "",
    },
    select: { id: true, label: true, text: true, method: true, carrier: true, pointId: true, deliveryInfo: true, isDefault: true, recipient: true, phone: true, postalCode: true, createdAt: true },
    });
  });
  return NextResponse.json({ address }, { status: 201 });
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Запрос отклонён: неверный Origin" }, { status: 403 });
  }
  const userId = await currentUserId(request);
  if (!userId) return NextResponse.json({ error: "Требуется вход" }, { status: 401 });

  const parsed = addressUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Ожидается { id } или { id, ...поля адреса }" },
      { status: 400 },
    );
  }

  const { id, ...fields } = parsed.data;
  const address = await db.address.findFirst({ where: { id, userId } });
  if (!address) {
    return NextResponse.json({ error: "Адрес не найден" }, { status: 404 });
  }

  // Только id - назначить основным (ряд «Сделать основным» в карточке).
  if (Object.values(fields).every((value) => value === undefined)) {
    await db.$transaction([
      db.address.updateMany({ where: { userId }, data: { isDefault: false } }),
      db.address.update({ where: { id }, data: { isDefault: true } }),
    ]);
    return NextResponse.json({ ok: true });
  }

  const { method } = fields;
  const data = {
    ...(fields.label !== undefined ? { label: fields.label } : {}),
    ...(fields.text !== undefined ? { text: fields.text } : {}),
    ...(method !== undefined ? { method } : {}),
    // Самовывоз не хранит данные ПВЗ; при смене способа они очищаются
    ...(method === "pickup"
      ? { carrier: "", pointId: "", deliveryInfo: "" }
      : {
          ...(fields.carrier !== undefined ? { carrier: fields.carrier } : {}),
          ...(fields.pointId !== undefined ? { pointId: fields.pointId } : {}),
          ...(fields.deliveryInfo !== undefined
            ? { deliveryInfo: fields.deliveryInfo }
            : {}),
        }),
    ...(fields.isDefault !== undefined ? { isDefault: fields.isDefault } : {}),
    ...(fields.recipient !== undefined ? { recipient: fields.recipient } : {}),
    ...(fields.phone !== undefined ? { phone: fields.phone } : {}),
    ...(fields.postalCode !== undefined ? { postalCode: fields.postalCode } : {}),
  };

  // Проверяем итоговое состояние: частичное тело не должно обходить обязательные поля
  const merged = { ...address, ...data };
  const requirementError = addressRequirementError({
    method: merged.method,
    carrier: merged.carrier,
    recipient: merged.recipient,
    phone: merged.phone,
    postalCode: merged.postalCode,
  });
  if (requirementError) {
    return NextResponse.json({ error: requirementError }, { status: 400 });
  }

  const updated = await db.$transaction(async (tx) => {
    if (fields.isDefault) {
      await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
    }
    return tx.address.update({
      where: { id },
      data,
      select: {
        id: true,
        label: true,
        text: true,
        method: true,
        carrier: true,
        pointId: true,
        deliveryInfo: true,
        isDefault: true,
        recipient: true,
        phone: true,
        postalCode: true,
        createdAt: true,
      },
    });
  });
  return NextResponse.json({ address: updated });
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Запрос отклонён: неверный Origin" }, { status: 403 });
  }
  const userId = await currentUserId(request);
  if (!userId) return NextResponse.json({ error: "Требуется вход" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === "number" && Number.isInteger(body.id) ? body.id : null;
  if (id === null) {
    return NextResponse.json({ error: "Ожидается { id }" }, { status: 400 });
  }

  // Удаляем только свой адрес: чужой id просто не найдётся.
  const result = await db.address.deleteMany({ where: { id, userId } });
  return NextResponse.json({ deleted: result.count });
}
