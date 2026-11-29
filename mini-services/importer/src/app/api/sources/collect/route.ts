import { NextResponse } from "next/server";
import { z } from "zod";
import { ValidationError, errorResponse } from "@/lib/api/errors";
import { readSignedBody } from "@/lib/internal-auth";
import { collectSource } from "@/lib/sources/collect";

/**
 * POST /api/sources/collect — сбор одного источника товара по ссылке.
 *
 * Тело: { url, productId } — ссылка на источник и id товара сайта.
 * Ответ: { source } — текст источника и список уже загруженных файлов фото.
 * Файлы грузит importer, записи галереи заводит сайт.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const requestSchema = z
  .object({
    url: z.string().trim().min(1).max(2048),
    productId: z.number().int().positive(),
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

    const parsed = requestSchema.safeParse(json);
    if (!parsed.success) {
      throw new ValidationError("Нужны ссылка на источник и id товара");
    }

    const source = await collectSource(parsed.data.url, parsed.data.productId);

    return NextResponse.json(
      { source },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
