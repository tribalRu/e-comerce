import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ConflictError,
  ValidationError,
  errorResponse,
} from "@/lib/api/errors";
import {
  fetchSiteSpecDictionary,
  parseJsonBody,
  resolveAliasValue,
  runDb,
  serializeSpecAlias,
} from "@/lib/api/spec-aliases";
import { readSignedBody } from "@/lib/internal-auth";
import { db } from "@/lib/db";
import { formatZodIssues } from "@/lib/validation/import";

/**
 * GET /api/spec-aliases — ручные EN→RU алиасы характеристик (Task 3).
 *
 * POST /api/spec-aliases — создание алиаса.
 *
 * Доступ только по HMAC-подписи (запросы идут через админский прокси сайта).
 * Поле и RU-значение сверяются со справочником характеристик сайта: алиас
 * без значения в справочнике бесполезен. Дубль (поле + EN-значение) — 409.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const createSchema = z
  .object({
    field: z.string().trim().min(1).max(80),
    enValue: z.string().trim().min(1).max(80),
    ruValue: z.string().trim().min(1).max(120),
  })
  .strict();

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const auth = await readSignedBody(request);
    if (!auth.ok) return auth.response;

    const rows = await runDb(() =>
      db.specAlias.findMany({
        orderBy: [{ field: "asc" }, { enValue: "asc" }],
      }),
    );

    return NextResponse.json(
      { items: rows.map(serializeSpecAlias) },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const auth = await readSignedBody(request);
    if (!auth.ok) return auth.response;

    const parsed = createSchema.safeParse(parseJsonBody(auth.body));
    if (!parsed.success) {
      throw new ValidationError(
        "Некорректные данные алиаса",
        formatZodIssues(parsed.error),
      );
    }

    const { field, enValue, ruValue } = parsed.data;
    const dictionary = await fetchSiteSpecDictionary();
    // Сохраняем значение ровно так, как его отдаёт справочник сайта.
    const canonicalValue = resolveAliasValue(field, ruValue, dictionary);

    const existing = await runDb(() =>
      db.specAlias.findUnique({
        where: { field_enValue: { field, enValue } },
      }),
    );
    if (existing) throw new ConflictError("Такой алиас уже существует");

    // Гонка двух одинаковых POST'ов: уникальный индекс → 409 (runDb).
    const row = await runDb(() =>
      db.specAlias.create({ data: { field, enValue, ruValue: canonicalValue } }),
    );

    return NextResponse.json(
      { item: serializeSpecAlias(row) },
      { status: 201, headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
