// GET /api/spec-options — справочники значений характеристик.
// Ответ: { items: [{ id, field, value, parentField, parentValue, sort }] }.
// При первом обращении таблица заполняется значениями по умолчанию.
// Доступен только администратору.
//
// POST /api/spec-options { field, value, parentValue? } — добавить значение.
// Ответ: 201 { item } | 400 | 409 (такое значение уже есть) | 500.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isAdminRequest, requireAdmin } from "@/lib/admin-auth";
import { ensureSpecOptionDefaults } from "@/lib/spec-options-server";
import { isPublicEdgeRequest, publicEdgeNotFound } from "@/lib/access-control";
import { findDuplicate, validateOptionInput } from "./_shared";

const SELECT = {
  id: true,
  field: true,
  value: true,
  parentField: true,
  parentValue: true,
  sort: true,
} as const;

export async function GET(request: NextRequest) {
  try {
    // На публичном периметре справочников нет — 404.
    if (isPublicEdgeRequest(request)) {
      return publicEdgeNotFound();
    }
    // Справочники — данные админки: без авторизации не отдаём
    if (!isAdminRequest(request)) {
      return NextResponse.json(
        { error: "Требуется авторизация администратора" },
        { status: 401 }
      );
    }

    await ensureSpecOptionDefaults();
    const items = await db.specOption.findMany({
      select: SELECT,
      orderBy: [{ field: "asc" }, { sort: "asc" }, { value: "asc" }],
    });
    return NextResponse.json({ items });
  } catch (error) {
    console.error("GET /api/spec-options:", error);
    return NextResponse.json({ error: "Не удалось загрузить справочники" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const body = await request.json().catch(() => null);
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Некорректное тело запроса" }, { status: 400 });
    }
    const parsed = validateOptionInput(body as Record<string, unknown>);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const duplicate = await findDuplicate(db, parsed.option);
    if (duplicate) {
      return NextResponse.json(
        { error: `Значение «${parsed.option.value}» уже есть в списке` },
        { status: 409 }
      );
    }

    const last = await db.specOption.findFirst({
      where: { field: parsed.option.field },
      orderBy: { sort: "desc" },
      select: { sort: true },
    });

    const item = await db.specOption.create({
      data: { ...parsed.option, sort: (last?.sort ?? -1) + 1 },
      select: SELECT,
    });
    return NextResponse.json({ item }, { status: 201 });
  } catch (error) {
    console.error("POST /api/spec-options:", error);
    return NextResponse.json({ error: "Не удалось добавить значение" }, { status: 500 });
  }
}
