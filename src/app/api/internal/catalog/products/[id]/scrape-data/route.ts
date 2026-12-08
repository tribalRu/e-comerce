import { NextResponse } from "next/server";
import { z } from "zod";
import { parseSourceCodesInput, parseSpecsInput } from "@/app/api/products/_shared";
import { normalizeProductSpecs } from "@/components/shop/types";
import { db } from "@/lib/db";
import { mergeJsonKeepingOld, mergeSpecsJson } from "@/lib/spec-merge";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { buildSearchTerms } from "@/lib/translit";
import { invalidRequest, parseJsonBody, parseProductId } from "../../../_shared";

/**
 * PATCH /api/internal/catalog/products/[id]/scrape-data — обновить только
 * данные скрапинга. Цена, статус, slug, категория и любые неизвестные поля
 * запрещены: ими управляет администратор/сайт, а не importer.
 *
 * Оригинал EN (sourceName/sourceDescription/brandOriginal) и поля каталога,
 * которые меняет только админ (price, status, slug, категория), importer
 * перезаписать не может. specs/sourceCodes принимаются как сырые EN-данные
 * источника и проходят ту же валидацию, что и админский PUT.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const scrapeDataSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    brand: z.string().trim().min(1).max(80).optional(),
    description: z.string().max(20_000).optional(),
    /** Заполняет описание только если оно сейчас пустое. */
    descriptionIfEmpty: z.string().max(20_000).optional(),
    originalPrice: z.number().finite().nonnegative().max(100_000_000).optional(),
    originalCurrency: z
      .string()
      .trim()
      .min(1)
      .max(8)
      .transform((value) => value.toUpperCase())
      .optional(),
    lastScrapedAt: z.iso.datetime({ offset: true }).optional(),
    // Момент автоматического перевода (этап 9): importer ставит его вместе
    // с RU-значениями name/description/specs
    translatedAt: z.iso.datetime({ offset: true }).optional(),
    // Сырые характеристики источника (EN) и коды площадок — объекты
    specs: z.unknown().optional(),
    sourceCodes: z.unknown().optional(),
  })
  .strict();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authenticated = await readInternalBody(request);
  if (!authenticated.ok) return authenticated.response;

  const { id: rawId } = await context.params;
  const id = parseProductId(rawId);
  if (typeof id !== "number") return id;

  const json = parseJsonBody(authenticated.body);
  if (!json.ok) return json.response;

  const parsed = scrapeDataSchema.safeParse(json.data);
  if (!parsed.success) {
    return invalidRequest("Недопустимые поля данных скрапинга");
  }

  // specs/sourceCodes валидируем тем же кодом, что и админский PUT
  const specsJson = parseSpecsInput(parsed.data.specs ?? null);
  if (!specsJson.ok) {
    return invalidRequest(`Некорректные характеристики: ${specsJson.error}`);
  }
  const sourceCodesJson = parseSourceCodesInput(parsed.data.sourceCodes ?? null);
  if (!sourceCodesJson.ok) {
    return invalidRequest(`Некорректные коды площадок: ${sourceCodesJson.error}`);
  }

  try {
    const product = await db.product.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        brand: true,
        brandOriginal: true,
        sourceName: true,
        description: true,
        specs: true,
        sourceCodes: true,
      },
    });
    if (!product) {
      return internalError(404, "NOT_FOUND", "Товар не найден");
    }

    const input = parsed.data;
    const data: {
      name?: string;
      brand?: string;
      description?: string;
      originalPrice?: number;
      originalCurrency?: string;
      lastScrapedAt?: Date;
      translatedAt?: Date;
      specs?: string;
      sourceCodes?: string;
      searchTerms?: string;
    } = {};

    if (input.name !== undefined) data.name = input.name;
    if (input.brand !== undefined) data.brand = input.brand;
    if (input.description !== undefined) data.description = input.description;
    // descriptionIfEmpty не перезаписывает отредактированное вручную описание.
    if (
      input.descriptionIfEmpty !== undefined &&
      product.description.trim() === ""
    ) {
      data.description = input.descriptionIfEmpty;
    }
    if (input.originalPrice !== undefined) data.originalPrice = input.originalPrice;
    if (input.originalCurrency !== undefined) data.originalCurrency = input.originalCurrency;
    if (input.lastScrapedAt !== undefined) data.lastScrapedAt = new Date(input.lastScrapedAt);
    if (input.translatedAt !== undefined) data.translatedAt = new Date(input.translatedAt);
    if (input.specs !== undefined) {
      // Refresh не ухудшает карточку: отсутствующие/пустые значения
      // источника сохраняют прежние (lib/spec-merge).
      data.specs = mergeSpecsJson(product.specs, specsJson.json);
    }
    if (input.sourceCodes !== undefined) {
      data.sourceCodes = mergeJsonKeepingOld(product.sourceCodes, sourceCodesJson.json);
    }

    // Поисковый индекс пересобирается, если изменилось хоть одно из полей,
    // из которых он строится (name/brand/specs → character, productLine)
    if (data.name !== undefined || data.brand !== undefined || data.specs !== undefined) {
      const mergedName = data.name ?? product.name;
      const mergedBrand = data.brand ?? product.brand;
      const mergedSpecs = normalizeProductSpecs(data.specs ?? product.specs);
      data.searchTerms = buildSearchTerms({
        name: mergedName,
        sourceName: product.sourceName,
        brand: mergedBrand,
        brandOriginal: product.brandOriginal,
        character: mergedSpecs.character,
        productLine: mergedSpecs.productLine,
      });
    }

    if (Object.keys(data).length > 0) {
      await db.product.update({ where: { id }, data });
    }

    return NextResponse.json(
      { productId: id },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("PATCH /api/internal/catalog/products/[id]/scrape-data:", error);
    return internalError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
  }
}
