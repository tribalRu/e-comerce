import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  parseSourceCodesInput,
  parseSpecsInput,
  slugifyName,
} from "@/app/api/products/_shared";
import { normalizeProductSpecs } from "@/components/shop/types";
import { db } from "@/lib/db";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { buildSearchTerms } from "@/lib/translit";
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
 *
 * Оригинал EN фиксируется на сайте: sourceName = name, sourceDescription =
 * description, brandOriginal = brand. Перевод позже меняет name/description/brand
 * (RU-варианты), оригинал остаётся неизменным для сверки и переревода.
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
    // Сырые характеристики источника (значения EN) — объект; сайт валидирует
    // и пересчитывает метрические единицы так же, как в админском PUT
    specs: z.unknown().optional(),
    // Коды площадок: ASIN/TCIN/DPCI/walmartId/артикул Mattel/UPC
    sourceCodes: z.unknown().optional(),
    // EN-оригиналы для учёта (закупка/склад): витрина их не показывает
    lineOriginal: z.string().trim().min(1).max(80).optional(),
    characterOriginal: z.string().trim().min(1).max(80).optional(),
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

  // specs/sourceCodes валидируем тем же кодом, что и админский PUT:
  // метрические единицы пересчитываются, битые значения отклоняются
  const specsJson = parseSpecsInput(parsed.data.specs ?? null);
  if (!specsJson.ok) {
    return invalidRequest(`Некорректные характеристики черновика: ${specsJson.error}`);
  }
  const sourceCodesJson = parseSourceCodesInput(parsed.data.sourceCodes ?? null);
  if (!sourceCodesJson.ok) {
    return invalidRequest(`Некорректные коды площадок: ${sourceCodesJson.error}`);
  }

  try {
    const result = await findOrCreateDraft(parsed.data, {
      specs: specsJson.json,
      sourceCodes: sourceCodesJson.json,
    });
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
  enriched: { specs: string; sourceCodes: string },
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

  // Характеристики источника: персонаж и линейка включаются в поисковый
  // индекс, чтобы товар находился и по EN-написанию (Barbie и т.п.)
  const specsValue = normalizeProductSpecs(enriched.specs);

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
          brand: data.brand ?? "Zetashop",
          brandOriginal: data.brand ?? null,
          lineOriginal: data.lineOriginal ?? null,
          characterOriginal: data.characterOriginal ?? null,
          sourceName: data.name,
          sourceDescription: data.description ?? "",
          description: data.description ?? "",
          price: 0,
          image: "",
          stock: 0,
          featured: false,
          // Импортированная позиция - «Новинка» с таймером 30 дней
          badge: "new",
          newUntil: new Date(Date.now() + 30 * 86_400_000),
          specs: enriched.specs,
          sourceCodes: enriched.sourceCodes,
          categoryId: category.id,
          status: "draft",
          sourceUrl: data.sourceUrl,
          sourceSite: data.sourceSite,
          lastScrapedAt: new Date(),
          originalPrice: data.originalPrice ?? null,
          originalCurrency: data.originalCurrency ?? null,
          searchTerms: buildSearchTerms({
            name: data.name,
            brand: data.brand,
            character: specsValue.character,
            productLine: specsValue.productLine,
          }),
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
