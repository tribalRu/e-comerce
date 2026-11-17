import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { invalidRequest, parseJsonBody } from "../_shared";

/**
 * POST /api/internal/catalog/lookup — найти товары по sourceUrl.
 *
 * POST, а не GET: подпись покрывает тело запроса. Возвращает только найденные
 * ссылки: { found: { "<url>": productId } }.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const lookupSchema = z
  .object({
    urls: z.array(z.string().trim().min(1).max(2048)).min(1).max(50),
  })
  .strict();

export async function POST(request: Request): Promise<NextResponse> {
  const authenticated = await readInternalBody(request);
  if (!authenticated.ok) return authenticated.response;

  const json = parseJsonBody(authenticated.body);
  if (!json.ok) return json.response;

  const parsed = lookupSchema.safeParse(json.data);
  if (!parsed.success) {
    return invalidRequest("Передайте от 1 до 50 URL");
  }

  try {
    const products = await db.product.findMany({
      where: { sourceUrl: { in: parsed.data.urls } },
      select: { id: true, sourceUrl: true },
    });

    const found: Record<string, number> = {};
    for (const product of products) {
      if (product.sourceUrl) found[product.sourceUrl] = product.id;
    }

    return NextResponse.json({ found }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("POST /api/internal/catalog/lookup:", error);
    return internalError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
  }
}
