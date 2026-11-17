import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { slugifyName } from "@/app/api/products/_shared";
import { db } from "@/lib/db";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import {
  invalidRequest,
  isHttpUrl,
  isUniqueViolation,
  parseJsonBody,
} from "../_shared";

/**
 * POST /api/internal/catalog/drafts — идемпотентно создать черновик товара.
 *
 * Вызывается только importer'ом с HMAC-подписью. Повторный запрос с тем же
 * sourceUrl возвращает существующий productId и existed: true.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const IMPORTED_CATEGORY_SLUG = "imported";
const IMPORTED_CATEGORY_NAME = "Импорт";
const IMPORTED_CATEGORY_SORT = 999;
const MAX_SLUG_ATTEMPTS = 20;

const sourceUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(isHttpUrl, "Ожидается корректный HTTP/HTTPS URL");

const draftSchema = z
  .object({
    sourceUrl: sourceUrlSchema,
    sourceSite: z.string().trim().min(1).max(32),
    name: z.string().trim().min(1).max(200),
    brand: z.string().trim().min(1).max(80).optional(),
    description: z.string().max(20_000).optional(),
    originalPrice: z.number().finite().nonnegative().max(100_000_000).optional(),
    originalCurrency: z
      .string()
      .trim()
      .min(1)
      .max(8)
      .transform((value) => value.toUpperCase())
      .optional(),
  })
  .strict();

type DraftInput = z.infer<typeof draftSchema>;

export async function POST(request: Request): Promise<NextResponse> {
  const authenticated = await readInternalBody(request);
  if (!authenticated.ok) return authenticated.response;

  const json = parseJsonBody(authenticated.body);
  if (!json.ok) return json.response;

  const parsed = draftSchema.safeParse(json.data);
  if (!parsed.success) {
    return invalidRequest("Некорректные данные черновика");
  }

  try {
    const result = await findOrCreateDraft(parsed.data);
    return NextResponse.json(result, {
      status: result.existed ? 200 : 201,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    console.error("POST /api/internal/catalog/drafts:", error);
    return internalError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
  }
}

async function findOrCreateDraft(
  data: DraftInput,
): Promise<{ productId: number; existed: boolean }> {
  const existing = await db.product.findUnique({
    where: { sourceUrl: data.sourceUrl },
    select: { id: true },
  });
  if (existing) return { productId: existing.id, existed: true };

  const category = await db.category.upsert({
    where: { slug: IMPORTED_CATEGORY_SLUG },
    update: { name: IMPORTED_CATEGORY_NAME },
    create: {
      slug: IMPORTED_CATEGORY_SLUG,
      name: IMPORTED_CATEGORY_NAME,
      sort: IMPORTED_CATEGORY_SORT,
    },
    select: { id: true },
  });

  const slugBase = slugifyName(data.name).slice(0, 80) || "tovar";
  const urlHash = createHash("sha256")
    .update(data.sourceUrl)
    .digest("hex")
    .slice(0, 8);

  for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt += 1) {
    const slug = attempt === 0 ? `${slugBase}-${urlHash}` : `${slugBase}-${urlHash}-${attempt + 1}`;

    try {
      const product = await db.product.create({
        data: {
          slug,
          name: data.name,
          brand: data.brand ?? "КуклаМаркет",
          description: data.description ?? "",
          price: 0,
          image: "",
          stock: 0,
          featured: false,
          specs: "",
          categoryId: category.id,
          status: "draft",
          sourceUrl: data.sourceUrl,
          sourceSite: data.sourceSite,
          lastScrapedAt: new Date(),
          originalPrice: data.originalPrice ?? null,
          originalCurrency: data.originalCurrency ?? null,
        },
        select: { id: true },
      });

      return { productId: product.id, existed: false };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;

      // Гонка по sourceUrl: параллельный запрос уже создал черновик.
      const raced = await db.product.findUnique({
        where: { sourceUrl: data.sourceUrl },
        select: { id: true },
      });
      if (raced) return { productId: raced.id, existed: true };

      // Иначе конфликт slug — пробуем следующий суффикс.
    }
  }

  throw new Error("Не удалось подобрать уникальный slug черновика");
}
