// PUT /api/collections/[id] — правка коллекции (CMS): { name?, slug?, sort? } —
// все поля опциональны. slug при передаче должен быть свободен (уникален, кроме
// этой же коллекции). Ответ: 200 { id, slug, name, sort, count } | 400 | 404 | 500.
// DELETE /api/collections/[id] — удаление коллекции. Разрешено всегда: товары
// остаются на витрине, связи ProductCollection снимаются каскадом — метки
// просто исчезают с витрины.
// Ответ: 200 { ok: true } | 404 | 500.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { validateCollectionName, validateCollectionSlug, validateCollectionSort } from "../_shared";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const { id } = await params;
    const collectionId = /^\d+$/.test(id) ? Number.parseInt(id, 10) : Number.NaN;

    if (!Number.isInteger(collectionId) || collectionId < 1) {
      return NextResponse.json({ error: "Коллекция не найдена" }, { status: 404 });
    }

    const existing = await db.collection.findUnique({ where: { id: collectionId } });
    if (!existing) {
      return NextResponse.json({ error: "Коллекция не найдена" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Некорректное тело запроса" }, { status: 400 });
    }
    const raw = body as Record<string, unknown>;

    const data: { name?: string; slug?: string; sort?: number } = {};

    if (raw.name !== undefined) {
      const nameResult = validateCollectionName(raw.name);
      if (!nameResult.ok) {
        return NextResponse.json({ error: nameResult.error }, { status: 400 });
      }
      data.name = nameResult.name;
    }

    if (raw.slug !== undefined) {
      const slugResult = validateCollectionSlug(raw.slug);
      if (!slugResult.ok) {
        return NextResponse.json({ error: slugResult.error }, { status: 400 });
      }
      const taken = await db.collection.findUnique({ where: { slug: slugResult.slug } });
      if (taken && taken.id !== collectionId) {
        return NextResponse.json(
          { error: `Адрес «${slugResult.slug}» уже занят другой коллекцией` },
          { status: 400 }
        );
      }
      data.slug = slugResult.slug;
    }

    if (raw.sort !== undefined) {
      const sortResult = validateCollectionSort(raw.sort);
      if (!sortResult.ok) {
        return NextResponse.json({ error: sortResult.error }, { status: 400 });
      }
      data.sort = sortResult.sort;
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json(
        { error: "Нет полей для обновления: передайте name, slug или sort" },
        { status: 400 }
      );
    }

    const collection = await db.collection.update({
      where: { id: collectionId },
      data,
      include: { _count: { select: { products: true } } },
    });

    return NextResponse.json({
      id: collection.id,
      slug: collection.slug,
      name: collection.name,
      sort: collection.sort,
      count: collection._count.products,
    });
  } catch (error) {
    console.error("PUT /api/collections/[id]:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const { id } = await params;
    const collectionId = /^\d+$/.test(id) ? Number.parseInt(id, 10) : Number.NaN;

    if (!Number.isInteger(collectionId) || collectionId < 1) {
      return NextResponse.json({ error: "Коллекция не найдена" }, { status: 404 });
    }

    const collection = await db.collection.findUnique({
      where: { id: collectionId },
      include: { _count: { select: { products: true } } },
    });
    if (!collection) {
      return NextResponse.json({ error: "Коллекция не найдена" }, { status: 404 });
    }

    // Связи ProductCollection удалятся каскадом: товары останутся на витрине
    await db.collection.delete({ where: { id: collectionId } });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/collections/[id]:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
