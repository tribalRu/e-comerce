// Адреса доставки покупателя в личном кабинете.
//
// GET    /api/account/addresses         - список адресов (нужна сессия);
// POST   /api/account/addresses         - { label?, text } добавить;
// DELETE /api/account/addresses         - { id } удалить свой адрес.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { isSameOrigin } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CARRIERS = ["post", "yandex", "ozon"] as const;

const addressSchema = z
  .object({
    label: z.string().trim().max(40).optional(),
    // Адрес именно для доставки: адрес доставки или ПВЗ/отделение
    text: z.string().trim().min(5).max(300),
    method: z.enum(["pickup", "carrier"]).default("pickup"),
    carrier: z.enum(CARRIERS).optional(),
    // id ПВЗ/отделения из виджета перевозчика
    pointId: z.string().trim().max(64).optional(),
    // Срок доставки ТК (из виджета), показываем позже в корзине/шапке
    deliveryInfo: z.string().trim().max(200).optional(),
    // Сделать адрес основным (единственным с флагом у покупателя)
    isDefault: z.boolean().optional(),
  })
  .refine((value) => value.method !== "carrier" || value.carrier !== undefined, {
    message: "Выберите транспортную компанию",
    path: ["carrier"],
  });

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
    select: { id: true, label: true, text: true, method: true, carrier: true, pointId: true, deliveryInfo: true, isDefault: true, createdAt: true },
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
    },
    select: { id: true, label: true, text: true, method: true, carrier: true, pointId: true, deliveryInfo: true, isDefault: true, createdAt: true },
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

  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === "number" && Number.isInteger(body.id) ? body.id : null;
  if (id === null) {
    return NextResponse.json({ error: "Ожидается { id }" }, { status: 400 });
  }

  const address = await db.address.findFirst({ where: { id, userId }, select: { id: true } });
  if (!address) {
    return NextResponse.json({ error: "Адрес не найден" }, { status: 404 });
  }
  await db.$transaction([
    db.address.updateMany({ where: { userId }, data: { isDefault: false } }),
    db.address.update({ where: { id }, data: { isDefault: true } }),
  ]);
  return NextResponse.json({ ok: true });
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
