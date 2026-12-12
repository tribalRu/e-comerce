// Списки покупателя в аккаунте: «Избранное» и «Купить позже».
//
// GET    /api/lists            - списки текущего пользователя (нужна сессия);
// POST   /api/lists            - { kind, productId } добавить (идемпотентно);
// DELETE /api/lists            - { kind, productId } убрать.
//
// Пока пользователь не вошёл, те же списки живут в localStorage браузера
// (product-lists.ts) и переносятся сюда через POST /api/lists/sync.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { isSameOrigin } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const listEntrySchema = z.object({
  kind: z.enum(["favorite", "later"]),
  productId: z.number().int().positive(),
});

/** Покупатель по сессии Better Auth или null. */
export async function currentUserId(request: Request): Promise<string | null> {
  const session = await auth.api.getSession({ headers: request.headers });
  return session?.user.id ?? null;
}

export function unauthorized(): NextResponse {
  return NextResponse.json({ error: "Требуется вход" }, { status: 401 });
}

export function forbiddenOrigin(): NextResponse {
  return NextResponse.json({ error: "Запрос отклонён: неверный Origin" }, { status: 403 });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const userId = await currentUserId(request);
  if (!userId) return unauthorized();

  const items = await db.productListEntry.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { kind: true, productId: true, createdAt: true },
  });
  return NextResponse.json({ items }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  const userId = await currentUserId(request);
  if (!userId) return unauthorized();

  const parsed = listEntrySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Ожидается { kind, productId }" }, { status: 400 });
  }
  const { kind, productId } = parsed.data;

  const product = await db.product.findUnique({ where: { id: productId }, select: { id: true } });
  if (!product) {
    return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
  }

  await db.productListEntry.upsert({
    where: { userId_kind_productId: { userId, kind, productId } },
    create: { userId, kind, productId },
    update: {},
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  const userId = await currentUserId(request);
  if (!userId) return unauthorized();

  const parsed = listEntrySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Ожидается { kind, productId }" }, { status: 400 });
  }

  await db.productListEntry.deleteMany({
    where: { userId, kind: parsed.data.kind, productId: parsed.data.productId },
  });
  return NextResponse.json({ ok: true });
}
