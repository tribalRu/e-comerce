import { NextResponse } from "next/server";
import {
  DatabaseError,
  NotFoundError,
  ValidationError,
  errorResponse,
} from "@/lib/api/errors";
import { serializeImportDetails } from "@/lib/api/serialize";
import { readSignedBody } from "@/lib/internal-auth";
import { db } from "@/lib/db";

/**
 * GET /api/imports/[id] — статус импорта и каждого его ImportItem.
 *
 * Доступ только по HMAC-подписи. Нечисловой id — 400,
 * несуществующий импорт — 404.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const auth = await readSignedBody(request);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    const importId = parseImportId(id);

    const record = await findImport(importId);
    if (!record) {
      throw new NotFoundError();
    }

    return NextResponse.json(serializeImportDetails(record), {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

async function findImport(importId: number) {
  try {
    return await db.import.findUnique({
      where: { id: importId },
      include: { items: { orderBy: { id: "asc" } } },
    });
  } catch (error) {
    throw new DatabaseError("Не удалось получить импорт", { cause: error });
  }
}

/** id в маршруте — строка; допускается только положительное целое. */
function parseImportId(value: string): number {
  if (!/^\d+$/.test(value)) {
    throw new ValidationError("id импорта должен быть положительным целым числом");
  }

  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new ValidationError("id импорта должен быть положительным целым числом");
  }

  return id;
}
