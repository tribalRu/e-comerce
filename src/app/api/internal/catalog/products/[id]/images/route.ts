import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { internalError, readInternalBody } from "@/lib/internal-auth";
import { isImportedImageUrl } from "@/lib/public-storage";
import {
  invalidRequest,
  isHttpUrl,
  parseJsonBody,
  parseProductId,
} from "../../../_shared";
import { MAX_IMAGES_PER_PRODUCT } from "@/app/api/products/_shared";

/**
 * POST /api/internal/catalog/products/[id]/images — записать изображения,
 * уже скачанные и сконвертированные importer'ом.
 *
 * Разрешены только файлы /images/uploads/<sha256>.webp (локальное хранилище)
 * либо <PUBLIC_STORAGE_URL>/<sha256>.webp (S3/MinIO/CDN). Повтор по sha256 в
 * рамках товара игнорируется. Если у товара ещё нет главного изображения,
 * главным становится первое добавленное. Product.image синхронизируется с ним.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const MAX_IMAGE_URL_LENGTH = 2048;

const imageSchema = z
  .object({
    url: z
      .string()
      .trim()
      .min(1)
      .max(MAX_IMAGE_URL_LENGTH)
      .refine(
        (value) => value.startsWith("/images/uploads/") || /^https?:\/\//.test(value),
        "Ожидается /images/uploads/<sha256>.webp или абсолютный URL хранилища",
      ),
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
  .refine((image) => isImportedImageUrl(image.url, image.sha256), {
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
        images: {
          select: {
            url: true,
            sha256: true,
            isMain: true,
            sortOrder: true,
          },
        },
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
    const seenUrls = new Set(product.images.map((image) => image.url));
    let hasMain = product.images.some((image) => image.isMain);
    let nextSortOrder =
      product.images.reduce(
        (max, image) => Math.max(max, image.sortOrder),
        -1,
      ) + 1;
    let remaining = Math.max(
      0,
      MAX_IMAGES_PER_PRODUCT - product.images.length,
    );

    const toCreate: {
      productId: number;
      url: string;
      sourceUrl: string | null;
      sha256: string;
      sortOrder: number;
      isMain: boolean;
    }[] = [];
    let ignored = 0;

    for (const image of parsed.data.images) {
      if (remaining <= 0) {
        ignored += 1;
        continue;
      }
      if (seenHashes.has(image.sha256) || seenUrls.has(image.url)) {
        continue;
      }

      seenHashes.add(image.sha256);
      seenUrls.add(image.url);

      // Существующая главная не меняется; новая становится главной только
      // если у товара её ещё нет.
      const isMain = !hasMain;
      if (isMain) hasMain = true;

      toCreate.push({
        productId: id,
        url: image.url,
        sourceUrl: image.sourceUrl ?? null,
        sha256: image.sha256,
        sortOrder: nextSortOrder,
        isMain,
      });
      nextSortOrder += 1;
      remaining -= 1;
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
      {
        productId: id,
        created: toCreate.length,
        ignored,
        maxImages: MAX_IMAGES_PER_PRODUCT,
        image: mainUrl,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("POST /api/internal/catalog/products/[id]/images:", error);
    return internalError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
  }
}
