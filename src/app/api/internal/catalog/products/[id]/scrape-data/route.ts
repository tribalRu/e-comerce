import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { invalidRequest, parseJsonBody, parseProductId } from "../../../_shared";

/**
 * PATCH /api/internal/catalog/products/[id]/scrape-data — обновить только
 * данные скрапинга. Цена, статус, slug, категория и любые неизвестные поля
 * запрещены: ими управляет администратор/сайт, а не importer.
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

  try {
    const product = await db.product.findUnique({
      where: { id },
      select: { id: true, description: true },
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
