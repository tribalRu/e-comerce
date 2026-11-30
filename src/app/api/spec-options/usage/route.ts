// GET /api/spec-options/usage?field=<field> — сколько товаров используют
// значение поля характеристики. Для мультиполей значение в массиве тоже
// считается. Ответ: { field, counts: { "<значение>": <товаров> } }.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isAdminRequest } from "@/lib/admin-auth";
import { isSpecOptionField } from "@/lib/spec-options";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    // GET без тела: браузер не шлёт Origin, поэтому CSRF-проверка requireAdmin
    // здесь неприменима — ограничиваемся админской сессией.
    if (!isAdminRequest(request)) {
      return NextResponse.json(
        { error: "Требуется авторизация администратора" },
        { status: 401 },
      );
    }

    const field = request.nextUrl.searchParams.get("field") ?? "";
    if (!isSpecOptionField(field)) {
      return NextResponse.json(
        { error: "Неизвестное поле характеристики" },
        { status: 400 },
      );
    }

    // shortcut: подсчёт по строке specs (поиск ключа поля + разбор JSON).
    // При росте каталога — отдельная таблица связей товар↔значение.
    const rows = await db.product.findMany({
      where: { specs: { contains: `"${field}"` } },
      select: { specs: true },
    });

    const counts: Record<string, number> = {};
    for (const row of rows) {
      for (const value of readSpecValues(row.specs, field)) {
        counts[value] = (counts[value] ?? 0) + 1;
      }
    }

    return NextResponse.json(
      { field, counts },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("GET /api/spec-options/usage:", error);
    return NextResponse.json(
      { error: "Не удалось посчитать использование" },
      { status: 500 },
    );
  }
}

/** Значения поля из JSON-строки характеристик товара (строка или массив строк). */
function readSpecValues(specs: string, field: string): string[] {
  if (!specs) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(specs);
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const value = (parsed as Record<string, unknown>)[field];
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is string => typeof item === "string" && item.trim() !== "",
  );
}
