// GET /api/admin/reviews/authors - авторы, у которых есть отзывы.
// Только администратор. Ответ: [{ id, name }] по имени.
// Нужен для фильтра по автору: имя бывает на кириллице и латинице, а SQLite
// LIKE регистронезависим только для латиницы. Поэтому поиск по имени делает
// клиент (JS toLowerCase), а основная ручка фильтрует по точным userIds.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isAdminRequest } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    if (!isAdminAllowed(request)) {
      return publicEdgeNotFound();
    }
    if (!isAdminRequest(request)) {
      return NextResponse.json(
        { error: "Требуется авторизация администратора" },
        { status: 401 },
      );
    }

    const users = await db.user.findMany({
      where: { reviews: { some: {} } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });

    return NextResponse.json(
      users.map((user) => ({ id: user.id, name: user.name || "Покупатель" })),
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("GET /api/admin/reviews/authors:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500 },
    );
  }
}
