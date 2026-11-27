import { NextResponse } from "next/server";
import { z } from "zod";
import { ValidationError, errorResponse } from "@/lib/api/errors";
import { readSignedBody } from "@/lib/internal-auth";
import { translateProduct } from "@/lib/translate";

/**
 * POST /api/translate — перевести тексты товара на русский (этап 9).
 *
 * Тело: { name, description?, brand?, specs? } — EN-оригинал из БД сайта
 * (sourceName/sourceDescription/brandOriginal/specs). Ответ: перевод или
 * { translated: false, reason } — мягкая стадия, провайдеры не настроены.
 * Кэш в Translation не тратит LLM-вызовы на повторные запросы.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const translateSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    description: z.string().max(20_000).optional(),
    brand: z.string().trim().max(80).optional(),
    specs: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const auth = await readSignedBody(request);
    if (!auth.ok) return auth.response;

    let json: unknown;
    try {
      json = JSON.parse(auth.body);
    } catch {
      throw new ValidationError("Тело запроса должно быть корректным JSON");
    }

    const parsed = translateSchema.safeParse(json);
    if (!parsed.success) {
      throw new ValidationError("Некорректные данные перевода");
    }

    const translated = await translateProduct({
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      brand: parsed.data.brand ?? null,
      specs: parsed.data.specs ?? null,
    });

    if (translated === null) {
      return NextResponse.json(
        { translated: false, reason: "Переводчики не настроены или SCRAPER_MODE=stub" },
        { headers: { "cache-control": "no-store" } },
      );
    }

    return NextResponse.json(
      {
        translated: true,
        nameRu: translated.nameRu,
        descriptionRu: translated.descriptionRu,
        brandRu: translated.brandRu,
        specs: translated.specs,
        warnings: translated.warnings,
        provider: translated.provider,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
