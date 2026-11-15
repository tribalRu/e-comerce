// PUT /api/spec-options/[id] { value?, parentValue? } — изменить значение.
// Если это значение-родитель (например, длина волос), у зависимых вариантов
// обновляется parentValue. Ответ: 200 { item } | 400 | 404 | 409 | 500.
//
// DELETE /api/spec-options/[id] — удалить значение вместе с зависимыми
// вариантами. Ответ: 200 { ok: true } | 404 | 500.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { findDuplicate, validateOptionInput } from "../_shared";

const SELECT = {
  id: true,
  field: true,
  value: true,
  parentField: true,
  parentValue: true,
  sort: true,
} as const;

async function parseId(params: Promise<{ id: string }>): Promise<number | null> {
  const { id } = await params;
  const parsed = /^\d+$/.test(id) ? Number.parseInt(id, 10) : Number.NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const id = await parseId(params);
    if (id === null) {
      return NextResponse.json({ error: "Значение не найдено" }, { status: 404 });
    }
    const existing = await db.specOption.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Значение не найдено" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Некорректное тело запроса" }, { status: 400 });
    }
    const raw = body as Record<string, unknown>;

    const parsed = validateOptionInput({
      field: existing.field,
      value: raw.value !== undefined ? raw.value : existing.value,
      parentValue: raw.parentValue !== undefined ? raw.parentValue : existing.parentValue,
    });
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const duplicate = await findDuplicate(db, parsed.option, existing.id);
    if (duplicate) {
      return NextResponse.json(
        { error: `Значение «${parsed.option.value}» уже есть в списке` },
        { status: 409 }
      );
    }

    const item = await db.$transaction(async (tx) => {
      const updated = await tx.specOption.update({
        where: { id: existing.id },
        data: {
          value: parsed.option.value,
          parentValue: parsed.option.parentValue,
        },
        select: SELECT,
      });

      // Значение-родитель переименовали — подтягиваем зависимые варианты
      if (existing.value !== parsed.option.value) {
        await tx.specOption.updateMany({
          where: { parentField: existing.field, parentValue: existing.value },
          data: { parentValue: parsed.option.value },
        });
      }
      return updated;
    });

    return NextResponse.json({ item });
  } catch (error) {
    console.error("PUT /api/spec-options/[id]:", error);
    return NextResponse.json({ error: "Не удалось изменить значение" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const id = await parseId(params);
    if (id === null) {
      return NextResponse.json({ error: "Значение не найдено" }, { status: 404 });
    }
    const existing = await db.specOption.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Значение не найдено" }, { status: 404 });
    }

    await db.$transaction([
      db.specOption.deleteMany({
        where: { parentField: existing.field, parentValue: existing.value },
      }),
      db.specOption.delete({ where: { id: existing.id } }),
    ]);

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/spec-options/[id]:", error);
    return NextResponse.json({ error: "Не удалось удалить значение" }, { status: 500 });
  }
}
