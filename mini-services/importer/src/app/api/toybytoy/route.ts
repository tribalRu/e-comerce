import { NextResponse } from "next/server";
import { z } from "zod";
import { ValidationError, errorResponse } from "@/lib/api/errors";
import { readSignedBody } from "@/lib/internal-auth";
import { InvalidScrapedDataError } from "@/lib/scrapers/base";
import { fetchToybytoyArticle } from "@/lib/scrapers/toybytoy";

/**
 * POST /api/toybytoy — текст статьи toybytoy по ссылке.
 *
 * Тело: { url } — ссылка на статью о кукле (https://www.toybytoy.com/doll/…).
 * Ответ: { title, description } — русский текст статьи без служебных блоков.
 * Ошибка разбора (статья не найдена, разметка изменилась) — 400 с сообщением,
 * сайт проксирует его админу без изменений.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const requestSchema = z
  .object({
    url: z.string().trim().min(1).max(2048),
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
      throw new ValidationError("Нужна ссылка на статью toybytoy");
    }

    let article;
    try {
      article = await fetchToybytoyArticle(parsed.data.url);
    } catch (error) {
      // Данные статьи не разобрались — это ответ на запрос, а не поломка сервиса.
      if (error instanceof InvalidScrapedDataError) {
        throw new ValidationError(error.message);
      }
      throw error;
    }

    return NextResponse.json(article, {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
