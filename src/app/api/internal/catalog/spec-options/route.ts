import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { ensureSpecOptionDefaults } from "@/lib/spec-options-server";

/**
 * GET /api/internal/catalog/spec-options — справочники значений характеристик
 * для importer'а (этап 9): словарь RU-значений используется при маппинге
 * EN-атрибутов источника. Только чтение; изменения — через админский
 * POST /api/spec-options.
 *
 * При обращении досеваются отсутствующие значения по умолчанию (включая
 * новые поля справочника).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<NextResponse> {
  // readInternalBody проверяет подпись (GET без тела — подпись по пустому body)
  const authenticated = await readInternalBody(request);
  if (!authenticated.ok) return authenticated.response;

  try {
    await ensureSpecOptionDefaults();
    const items = await db.specOption.findMany({
      select: {
        id: true,
        field: true,
        value: true,
        parentField: true,
        parentValue: true,
        sort: true,
      },
      orderBy: [{ field: "asc" }, { sort: "asc" }, { value: "asc" }],
    });
    return NextResponse.json(
      { items },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("GET /api/internal/catalog/spec-options:", error);
    return internalError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
  }
}
