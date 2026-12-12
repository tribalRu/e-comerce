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

const addressSchema = z.object({
  label: z.string().trim().max(40).optional(),
  text: z.string().trim().min(5).max(300),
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
    select: { id: true, label: true, text: true, createdAt: true },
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

  const address = await db.address.create({
    data: { userId, label: parsed.data.label ?? "", text: parsed.data.text },
    select: { id: true, label: true, text: true, createdAt: true },
  });
  return NextResponse.json({ address }, { status: 201 });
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
