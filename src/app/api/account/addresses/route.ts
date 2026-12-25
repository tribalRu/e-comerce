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
import { lookupDeliveryInfo } from "@/lib/delivery-lookup";
import { isCompletePhone } from "@/lib/phone";
import { isValidPersonName } from "@/lib/person-name";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CARRIERS = ["post", "yandex", "ozon"] as const;

const addressFieldsSchema = z.object({
  label: z.string().trim().max(40).optional(),
  // Адрес именно для доставки: адрес доставки или ПВЗ/отделение
  text: z.string().trim().min(5).max(300),
  // Части адреса отдельно: формы редактируют их, text остаётся готовой строкой
  region: z.string().trim().max(200).optional(),
  city: z.string().trim().max(200).optional(),
  street: z.string().trim().max(200).optional(),
  line2: z.string().trim().max(200).optional(),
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

// Обязательные поля зависят от способа получения: самовывоз - телефон,
// Почта - ФИО и индекс, Яндекс/Ozon - телефон.
function addressRequirementError(value: {
  method: string;
  carrier: string;
  recipient: string;
  phone: string;
  postalCode: string;
}): string | null {
  // Самовывоз: телефон обязателен, чтобы связаться с покупателем
  if (value.method === "pickup" && !value.phone) {
    return "Укажите номер телефона";
  }
  // Для Почты телефон необязателен, но если указан - должен быть полным
  if (value.phone && !isCompletePhone(value.phone)) {
    return "Укажите корректный номер телефона (10 цифр)";
  }
  // ФИО: только буквы, пробел, дефис или апостроф
  if (value.recipient && !isValidPersonName(value.recipient)) {
    return "ФИО может содержать только буквы";
  }
  if (value.method !== "carrier") return null;
  if (value.carrier === "post") {
    if (!value.recipient) return "Укажите ФИО получателя";
    if (!/^\d{6}$/.test(value.postalCode)) return "Укажите индекс (6 цифр)";
    return null;
  }
  if (value.carrier === "yandex" || value.carrier === "ozon") {
    if (!value.phone) return "Укажите номер телефона";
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

// Общий набор полей адреса в ответах (chatId-подобных секретов тут нет)
const ADDRESS_SELECT = {
  id: true,
  label: true,
  text: true,
  region: true,
  city: true,
  street: true,
  line2: true,
  method: true,
  carrier: true,
  pointId: true,
  deliveryInfo: true,
  isDefault: true,
  recipient: true,
  phone: true,
  postalCode: true,
  createdAt: true,
} as const;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const userId = await currentUserId(request);
  if (!userId) return NextResponse.json({ error: "Требуется вход" }, { status: 401 });

  const addresses = await db.address.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: ADDRESS_SELECT,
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

  // Срок из виджета не затираем; пустой для ТК ищем в справочнике orders
  const deliveryInfo =
    parsed.data.method === "carrier"
      ? (parsed.data.deliveryInfo ||
        (await lookupDeliveryInfo({
          carrier: parsed.data.carrier,
          city: parsed.data.city,
          region: parsed.data.region,
          postalCode: parsed.data.postalCode,
        }).catch(() => "")))
      : "";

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
      region: parsed.data.region ?? "",
      city: parsed.data.city ?? "",
      street: parsed.data.street ?? "",
      line2: parsed.data.line2 ?? "",
      method: parsed.data.method,
      // Перевозчик хранится только для доставки ТК
      carrier: parsed.data.method === "carrier" ? (parsed.data.carrier ?? "") : "",
      pointId: parsed.data.method === "carrier" ? (parsed.data.pointId ?? "") : "",
      deliveryInfo,
      isDefault: parsed.data.isDefault ?? false,
      recipient: parsed.data.recipient ?? "",
      phone: parsed.data.phone ?? "",
      postalCode: parsed.data.postalCode ?? "",
    },
    select: ADDRESS_SELECT,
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
    ...(fields.region !== undefined ? { region: fields.region } : {}),
    ...(fields.city !== undefined ? { city: fields.city } : {}),
    ...(fields.street !== undefined ? { street: fields.street } : {}),
    ...(fields.line2 !== undefined ? { line2: fields.line2 } : {}),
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

  // Пустой срок у ТК (например, после ручной правки адреса) ищем в справочнике
  const mergedDeliveryInfo =
    fields.deliveryInfo !== undefined ? fields.deliveryInfo : address.deliveryInfo;
  const mergedCarrier = data.carrier ?? address.carrier;
  const mergedCity = data.city ?? address.city;
  const mergedRegion = data.region ?? address.region;
  const mergedPostalCode = data.postalCode ?? address.postalCode;
  const resolvedDeliveryInfo =
    merged.method === "carrier" &&
    !mergedDeliveryInfo &&
    mergedCarrier &&
    (mergedCity || mergedPostalCode)
      ? await lookupDeliveryInfo({
          carrier: mergedCarrier,
          city: mergedCity,
          region: mergedRegion,
          postalCode: mergedPostalCode,
        }).catch(() => "")
      : "";

  const updated = await db.$transaction(async (tx) => {
    if (fields.isDefault) {
      await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
    }
    return tx.address.update({
      where: { id },
      data: resolvedDeliveryInfo ? { ...data, deliveryInfo: resolvedDeliveryInfo } : data,
      select: ADDRESS_SELECT,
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
