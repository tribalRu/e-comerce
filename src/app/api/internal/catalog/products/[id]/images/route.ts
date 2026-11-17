import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import {
  invalidRequest,
  isHttpUrl,
  parseJsonBody,
  parseProductId,
} from "../../../_shared";

/**
 * POST /api/internal/catalog/products/[id]/images — записать изображения,
 * уже скачанные и сконвертированные importer'ом.
 *
 * Разрешены только файлы /images/uploads/<sha256>.webp. Повтор по sha256 в
 * рамках товара игнорируется. Если у товара ещё нет главного изображения,
 * главным становится первое добавленное. Product.image синхронизируется с ним.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const UPLOAD_URL_PATTERN = /^\/images\/uploads\/[a-f0-9]{64}\.webp$/;

const imageSchema = z
  .object({
    url: z.string().trim().max(128).regex(UPLOAD_URL_PATTERN, "Ожидается /images/uploads/<sha256>.webp"),
    sha256: z.string().trim().regex(SHA256_PATTERN, "sha256 — 64 hex-символа в нижнем регистре"),
    sourceUrl: z
      .string()
      .trim()
      .max(2048)
      .refine(isHttpUrl, "sourceUrl должен быть HTTP/HTTPS-ссылкой")
      .optional(),
    sortOrder: z.number().int().min(0).max(100_000),
    isMain: z.boolean(),
  })
  .strict()
  .refine((image) => image.url === `/images/uploads/${image.sha256}.webp`, {
    message: "URL изображения должен соответствовать sha256",
  });

const bodySchema = z
  .object({
    images: z.array(imageSchema).min(1).max(50),
  })
  .strict();

export async function POST(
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

  const parsed = bodySchema.safeParse(json.data);
  if (!parsed.success) {
    return invalidRequest("Некорректный список изображений");
  }

  try {
    const product = await db.product.findUnique({
      where: { id },
      select: {
        id: true,
        image: true,
        images: { select: { url: true, sha256: true, isMain: true } },
      },
    });
    if (!product) {
      return internalError(404, "NOT_FOUND", "Товар не найден");
    }

    const seenHashes = new Set(
      product.images
        .map((image) => image.sha256)
        .filter((hash): hash is string => Boolean(hash)),
    );
    let hasMain = product.images.some((image) => image.isMain);

    const toCreate: {
      productId: number;
      url: string;
      sourceUrl: string | null;
      sha256: string;
      sortOrder: number;
      isMain: boolean;
    }[] = [];

    for (const image of parsed.data.images) {
      if (seenHashes.has(image.sha256)) continue;
      seenHashes.add(image.sha256);

      const isMain = !hasMain;
      if (isMain) hasMain = true;

      toCreate.push({
        productId: id,
        url: image.url,
        sourceUrl: image.sourceUrl ?? null,
        sha256: image.sha256,
        sortOrder: image.sortOrder,
        isMain,
      });
    }

    const mainUrl =
      product.images.find((image) => image.isMain)?.url ??
      toCreate.find((image) => image.isMain)?.url ??
      product.image;

    if (toCreate.length > 0) {
      await db.$transaction([
        db.productImage.createMany({ data: toCreate }),
        db.product.update({ where: { id }, data: { image: mainUrl } }),
      ]);
    } else if (mainUrl !== product.image) {
      await db.product.update({ where: { id }, data: { image: mainUrl } });
    }

    return NextResponse.json(
      { productId: id, created: toCreate.length, image: mainUrl },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("POST /api/internal/catalog/products/[id]/images:", error);
    return internalError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
  }
}
