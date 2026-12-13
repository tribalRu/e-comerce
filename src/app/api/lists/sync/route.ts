// POST /api/lists/sync - перенос локальных списков («Избранное», «Купить позже»
// из localStorage) в аккаунт при входе. Объединение по productId: серверные
// записи не теряются, локальные добавляются с сохранением даты.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isSameOrigin } from "@/lib/admin-auth";
import { currentUserId, forbiddenOrigin, unauthorized } from "../route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const syncSchema = z.object({
  entries: z
    .array(
      z.object({
        kind: z.enum(["favorite", "later"]),
        productId: z.number().int().positive(),
        addedAt: z.string().optional(),
      }),
    )
    .max(500),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  const userId = await currentUserId(request);
  if (!userId) return unauthorized();

  const parsed = syncSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Ожидается { entries: [...] }" }, { status: 400 });
  }

  // Устаревшие записи (товар удалён) пропускаем: иначе внешний ключ уронит весь перенос
  const productIds = [...new Set(parsed.data.entries.map((entry) => entry.productId))];
  const existing = new Set(
    (
      await db.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true },
      })
    ).map((product) => product.id),
  );

  for (const entry of parsed.data.entries) {
    if (!existing.has(entry.productId)) continue;
    const createdAt =
      entry.addedAt && !Number.isNaN(Date.parse(entry.addedAt))
        ? new Date(entry.addedAt)
        : new Date();
    await db.productListEntry.upsert({
      where: {
        userId_kind_productId: { userId, kind: entry.kind, productId: entry.productId },
      },
      create: { userId, kind: entry.kind, productId: entry.productId, createdAt },
      update: {},
    });
  }

  const items = await db.productListEntry.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { kind: true, productId: true, createdAt: true },
  });
  return NextResponse.json({ items }, { headers: { "cache-control": "no-store" } });
}
