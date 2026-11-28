import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ConflictError,
  NotFoundError,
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
 * PUT /api/spec-aliases/[id] — изменение ручного EN→RU алиаса (Task 3).
 *
 * DELETE /api/spec-aliases/[id] — удаление алиаса (204 без тела).
 *
 * Доступ только по HMAC-подписи. Поле алиаса неизменяемо: меняются EN- и
 * RU-значения, RU-значение сверяется со справочником характеристик сайта.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const updateSchema = z
  .object({
    enValue: z.string().trim().min(1).max(80).optional(),
    ruValue: z.string().trim().min(1).max(120).optional(),
  })
  .strict()
  .refine((data) => data.enValue !== undefined || data.ruValue !== undefined, {
    message: "Нужно указать enValue или ruValue",
  });

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const auth = await readSignedBody(request);
    if (!auth.ok) return auth.response;

    const aliasId = await parseId(context.params);
    const parsed = updateSchema.safeParse(parseJsonBody(auth.body));
    if (!parsed.success) {
      throw new ValidationError(
        "Некорректные данные алиаса",
        formatZodIssues(parsed.error),
      );
    }

    const current = await runDb(() =>
      db.specAlias.findUnique({ where: { id: aliasId } }),
    );
    if (!current) throw new NotFoundError("Алиас не найден");

    const enValue = parsed.data.enValue ?? current.enValue;
    // RU-значение сверяем со справочником только если его прислали: сохранённое
    // значение могло выпасть из справочника, и правку EN всё равно пускаем.
    let ruValue = current.ruValue;
    if (parsed.data.ruValue !== undefined) {
      const dictionary = await fetchSiteSpecDictionary();
      ruValue = resolveAliasValue(current.field, parsed.data.ruValue, dictionary);
    }

    const duplicate = await runDb(() =>
      db.specAlias.findUnique({
        where: { field_enValue: { field: current.field, enValue } },
      }),
    );
    if (duplicate && duplicate.id !== aliasId) {
      throw new ConflictError("Такой алиас уже существует");
    }

    const row = await runDb(() =>
      db.specAlias.update({
        where: { id: aliasId },
        data: { enValue, ruValue },
      }),
    );

    return NextResponse.json(
      { item: serializeSpecAlias(row) },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const auth = await readSignedBody(request);
    if (!auth.ok) return auth.response;

    const aliasId = await parseId(context.params);

    const existing = await runDb(() =>
      db.specAlias.findUnique({ where: { id: aliasId } }),
    );
    if (!existing) throw new NotFoundError("Алиас не найден");

    await runDb(() => db.specAlias.delete({ where: { id: aliasId } }));

    return new NextResponse(null, {
      status: 204,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/** id алиаса — положительное целое число; иначе 400. */
async function parseId(params: Promise<{ id: string }>): Promise<number> {
  const { id } = await params;
  if (!/^\d+$/.test(id)) {
    throw new ValidationError("id алиаса должен быть положительным целым числом");
  }

  const aliasId = Number(id);
  if (!Number.isSafeInteger(aliasId) || aliasId <= 0) {
    throw new ValidationError("id алиаса должен быть положительным целым числом");
  }
  return aliasId;
}
