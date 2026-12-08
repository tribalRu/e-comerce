// POST /api/products/[id]/sources/assemble — собрать один источник карточки.
//
// Сайт просит importer'а собрать ссылку (текст + уже загруженные фото),
// сохраняет вариант в строке ProductSource, добавляет новые фото в галерею
// и применяет лучший вариант имени/описания по приоритету источников.
//
// Ошибка источника не стирает прежний вариант: обновляются только status и
// error. Ошибка importer'а не меняет строку вообще. Цена, бренд, характеристики
// и EN-оригинал товара сбор не трогает.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Prisma, Product } from "@prisma/client";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { importerRequest, longImporterTimeoutMs } from "@/lib/importer-client";
import {
  importerErrorResponse,
  proxyError,
  readProxyJsonBody,
} from "@/app/api/importer/_shared";
import { isHttpUrl } from "@/app/api/internal/catalog/_shared";
import { slugifyName } from "@/app/api/products/_shared";
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  pickVariant,
  truncateToParagraphs,
  type ProductSourcePhoto,
} from "@/lib/product-sources";
import { toProductSourceInfo } from "@/lib/product-source-rows";
import { buildSearchTerms } from "@/lib/translit";
import { normalizeProductSpecs } from "@/components/shop/types";
import { isImportedImageUrl } from "@/lib/public-storage";
import { MAX_IMAGES_PER_PRODUCT } from "@/app/api/products/_shared";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Текст ошибки источника в строке ProductSource. */
const MAX_ERROR_LENGTH = 500;

/**
 * Фото источника: без этих полей файл в галерею не годится.
 * Схема та же, что во внутреннем API импорта: 64-hex sha256 и HTTP/HTTPS
 * sourceUrl — иначе в URL галереи попадёт мусор из ответа importer'а.
 */
const photoSchema = z.object({
  url: z.string().trim().min(1).max(2048),
  sha256: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/, "sha256 — 64 hex-символа в нижнем регистре"),
  sourceUrl: z
    .string()
    .trim()
    .max(2048)
    .refine(isHttpUrl, "sourceUrl должен быть HTTP/HTTPS-ссылкой"),
});

/** Зеркало CollectedSource importer'а: сервисы не делят типы между пакетами. */
interface CollectedSourceShape {
  source: string;
  url?: string;
  status: "ok" | "error";
  name?: string;
  description?: string;
  error?: string;
  photos?: unknown[];
  /** Все варианты страницы-линейки (включая первый) */
  variants?: CollectedSourceShape[];
}

const collectedSourceSchema: z.ZodType<CollectedSourceShape> = z.lazy(() =>
  z.object({
    source: z.string(),
    url: z.string().optional(),
    status: z.enum(["ok", "error"]),
    name: z.string().optional(),
    description: z.string().optional(),
    error: z.string().optional(),
    photos: z.array(z.unknown()).optional(),
    variants: z.array(collectedSourceSchema).optional(),
  }),
);

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const { id } = await params;
    const productId = Number(id);
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(productId) || productId <= 0) {
      return proxyError(
        400,
        "VALIDATION_ERROR",
        "id товара должен быть положительным целым числом",
      );
    }

    const product = await db.product.findUnique({ where: { id: productId } });
    if (!product) {
      return proxyError(404, "NOT_FOUND", "Товар не найден");
    }

    const parsedBody = await readProxyJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;

    const rawSourceId =
      typeof parsedBody.body === "object" &&
      parsedBody.body !== null &&
      !Array.isArray(parsedBody.body)
        ? (parsedBody.body as { sourceId?: unknown }).sourceId
        : undefined;
    if (
      typeof rawSourceId !== "number" ||
      !Number.isSafeInteger(rawSourceId) ||
      rawSourceId <= 0
    ) {
      return proxyError(
        400,
        "VALIDATION_ERROR",
        "sourceId должен быть положительным целым числом",
      );
    }

    const row = await db.productSource.findFirst({
      where: { id: rawSourceId, productId },
    });
    if (!row) {
      return proxyError(404, "NOT_FOUND", "Ссылка на источник не найдена");
    }

    // Вариант перевода — не ссылка: собирать нечего (url = ""), importer'у
    // такую строку отправлять бессмысленно.
    if (row.source === "translation") {
      return proxyError(
        400,
        "VALIDATION_ERROR",
        "Вариант перевода не собирается — он появляется после перевода",
      );
    }

    let collected: z.infer<typeof collectedSourceSchema>;
    try {
      const response = await importerRequest<{ source?: unknown }>(
        "POST",
        "/api/sources/collect",
        { url: row.url, productId },
        // Сбор тянет внешний сайт и фото — нужен длинный таймаут.
        { timeoutMs: longImporterTimeoutMs() },
      );
      const parsed = collectedSourceSchema.safeParse(response.body?.source);
      if (!parsed.success) {
        return proxyError(
          502,
          "IMPORTER_BAD_GATEWAY",
          "Ответ сервиса импорта не распознан",
        );
      }
      collected = parsed.data;
    } catch (error) {
      return importerErrorResponse(error);
    }

    if (collected.status === "error") {
      // Прежний вариант упавшего источника не стираем: меняются только
      // статус и сообщение об ошибке.
      const errorText = collected.error ?? "Источник недоступен";
      // Обрезка по границе слова и без разрыва суррогатных пар.
      const shortError = truncateToParagraphs(errorText, MAX_ERROR_LENGTH);
      const failed = await db.productSource.update({
        where: { id: row.id },
        data: {
          status: "error",
          error:
            shortError === "" ? errorText.slice(0, MAX_ERROR_LENGTH) : shortError,
        },
      });
      return NextResponse.json(
        {
          source: toProductSourceInfo(failed),
          applied: { name: null, description: null },
          photos: { added: 0, skipped: 0 },
        },
        { headers: { "cache-control": "no-store" } },
      );
    }

    const name = normalizeName(collected.name);
    const description = normalizeDescription(collected.description);
    const rawPhotos = collected.photos ?? [];
    const photos: ProductSourcePhoto[] = [];
    for (const photo of rawPhotos) {
      const parsed = photoSchema.safeParse(photo);
      if (!parsed.success) continue;
      // Чужой URL в галерею не берём: файл должен лежать в нашем хранилище
      // и соответствовать своему sha256 (как во внутреннем API импорта).
      if (!isImportedImageUrl(parsed.data.url, parsed.data.sha256)) continue;
      photos.push(parsed.data);
    }
    const rejected = rawPhotos.length - photos.length;
    // Одна строка лога на запрос: URL в лог не пишем (в query бывают токены).
    if (rejected > 0) {
      console.error(
        `POST /api/products/[id]/sources/assemble: отклонено фото: ${rejected} из ${rawPhotos.length}`,
      );
    }

    // Галерея и строка варианта пишутся в одной транзакции: чтение фото,
    // дедуп и вставка под одной блокировкой (BEGIN IMMEDIATE), поэтому
    // параллельный сбор не создаёт две строки с одним URL.
    const { updated, gallery } = await db.$transaction(async (tx) => {
      const merged = await mergeGallery(tx, productId, product.image, photos, rejected);
      const updatedRow = await tx.productSource.update({
        where: { id: row.id },
        data: {
          status: "ok",
          error: null,
          name,
          description,
          // Собственные фото источника (не галерея): дубликаты галереи не
          // должны обнулять материал ссылки — его показывает блок источников.
          photos: JSON.stringify(photos),
          fetchedAt: new Date(),
        },
      });
      return {
        updated: updatedRow,
        gallery: { added: merged.added, skipped: merged.skipped },
      };
    });

    // Линейка: дополнительные варианты страницы сохраняются отдельными
    // строками источника (URL + якорь), галерею ими не заливаем — иначе одно
    // «Разнести» добавит все фото всех кукол. Админ переключается «Источник:».
    // shortcut: якорь = slug куклы + позиция; смена порядка оставит старые
    // строки до ручной чистки, при необходимости — upsert по одному slug.
    const extraVariants = (collected.variants ?? []).slice(1);
    for (const [index, variant] of extraVariants.entries()) {
      if (variant.status !== "ok") continue;
      const variantName = normalizeName(variant.name);
      const variantDescription = normalizeDescription(variant.description);
      const variantPhotos: ProductSourcePhoto[] = [];
      for (const photo of variant.photos ?? []) {
        const parsedPhoto = photoSchema.safeParse(photo);
        if (parsedPhoto.success && isImportedImageUrl(parsedPhoto.data.url, parsedPhoto.data.sha256)) {
          variantPhotos.push(parsedPhoto.data);
        }
      }

      const anchor = `${slugifyName(variantName ?? "variant").slice(0, 40) || "variant"}-${index + 2}`;
      const variantUrl = `${row.url}#${anchor}`.slice(0, 2048);
      const variantData = {
        status: "ok",
        error: null,
        name: variantName,
        description: variantDescription,
        photos: JSON.stringify(variantPhotos),
        fetchedAt: new Date(),
      };
      await db.productSource.upsert({
        where: {
          productId_source_url: { productId, source: row.source, url: variantUrl },
        },
        create: { productId, source: row.source, url: variantUrl, ...variantData },
        update: variantData,
      });
    }

    const applied = await applyBestVariant(productId, product);

    return NextResponse.json(
      {
        source: toProductSourceInfo(updated),
        applied: {
          name: applied.name,
          description: applied.description,
        },
        photos: gallery,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("POST /api/products/[id]/sources/assemble:", error);
    return proxyError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
  }
}

/** Имя варианта: обрезанное, пустое — null. */
function normalizeName(raw: string | undefined): string | null {
  const trimmed = truncateToParagraphs(raw?.trim() ?? "", MAX_NAME_LENGTH).trim();
  if (trimmed === "") return null;
  return trimmed;
}

/** Описание варианта: по границе абзаца, пустое — null. */
function normalizeDescription(raw: string | undefined): string | null {
  const truncated = truncateToParagraphs(raw ?? "", MAX_DESCRIPTION_LENGTH).trim();
  if (truncated === "") return null;
  return truncated;
}

/**
 * Добавляет новые фото в галерею товара: дедуп по sha256 и url, добавление
 * в конец, лимит MAX_IMAGES_PER_PRODUCT. Главное фото не меняется — кроме
 * случая, когда у товара его вообще нет: тогда первое новое фото становится
 * главным. invalidCount — файлы без нужных полей: их в галерею не берём, но
 * админ видит их в счётчике skipped.
 *
 * Читает и пишет галерею в одной транзакции (вызывающий код): второй
 * параллельный сбор дождётся первого и увидит его фото. galleryPhotos —
 * фото, которые после слияния есть в галерее: только они попадают в JSON
 * варианта (фото вне галереи остаются в хранилище importer'а).
 */
async function mergeGallery(
  tx: Prisma.TransactionClient,
  productId: number,
  productImage: string,
  photos: ProductSourcePhoto[],
  invalidCount: number,
): Promise<{
  added: number;
  skipped: number;
  galleryPhotos: ProductSourcePhoto[];
}> {
  const existing = await tx.productImage.findMany({
    where: { productId },
    select: { url: true, sha256: true, sortOrder: true, isMain: true },
  });

  const seenHashes = new Set(
    existing
      .map((image) => image.sha256)
      .filter((hash): hash is string => Boolean(hash)),
  );
  const seenUrls = new Set(existing.map((image) => image.url));
  // Файлы, которые реально лежат в галерее: пара URL + sha256.
  const inGallery = new Set(
    existing.map((image) => galleryKey(image.url, image.sha256)),
  );
  let hasMain =
    existing.some((image) => image.isMain) || productImage.trim() !== "";
  let nextSortOrder =
    existing.reduce((max, image) => Math.max(max, image.sortOrder), -1) + 1;
  let remaining = Math.max(0, MAX_IMAGES_PER_PRODUCT - existing.length);

  const toCreate: Array<{
    productId: number;
    url: string;
    sourceUrl: string;
    sha256: string;
    sortOrder: number;
    isMain: boolean;
  }> = [];
  let skipped = invalidCount;

  for (const photo of photos) {
    if (remaining <= 0 || seenHashes.has(photo.sha256) || seenUrls.has(photo.url)) {
      skipped += 1;
      continue;
    }

    seenHashes.add(photo.sha256);
    seenUrls.add(photo.url);
    inGallery.add(galleryKey(photo.url, photo.sha256));

    const isMain = !hasMain;
    if (isMain) hasMain = true;

    toCreate.push({
      productId,
      url: photo.url,
      sourceUrl: photo.sourceUrl,
      sha256: photo.sha256,
      sortOrder: nextSortOrder,
      isMain,
    });
    nextSortOrder += 1;
    remaining -= 1;
  }

  if (toCreate.length > 0) {
    const main = toCreate.find((image) => image.isMain);
    await tx.productImage.createMany({ data: toCreate });
    if (main) {
      await tx.product.update({
        where: { id: productId },
        data: { image: main.url },
      });
    }
  }

  return {
    added: toCreate.length,
    skipped,
    galleryPhotos: photos.filter((photo) =>
      inGallery.has(galleryKey(photo.url, photo.sha256)),
    ),
  };
}

/** Ключ файла в галерее: URL + sha256 (фото с чужим URL — другой файл). */
function galleryKey(url: string, sha256: string | null): string {
  return `${url}\u0000${sha256 ?? ""}`;
}

/**
 * Применяет лучший вариант имени и описания по приоритету источников.
 * Цена, бренд, характеристики и EN-оригинал не трогаем; searchTerms
 * пересобираем под новое имя.
 */
async function applyBestVariant(
  productId: number,
  product: Product,
): Promise<{ name: string | null; description: string | null }> {
  const rows = await db.productSource.findMany({
    where: { productId },
    // Порядок ссылок в списке админки = порядок id (спека §4): внутри
    // источника первая ссылка — первый по приоритету.
    orderBy: { id: "asc" },
  });
  const sources = rows.map(toProductSourceInfo);
  const nameVariant = pickVariant(sources, "name");
  const descriptionVariant = pickVariant(sources, "description");
  if (!nameVariant && !descriptionVariant) {
    return { name: null, description: null };
  }

  const specs = normalizeProductSpecs(product.specs);
  const data: { name?: string; description?: string; searchTerms: string } = {
    searchTerms: buildSearchTerms({
      name: nameVariant?.value ?? product.name,
      sourceName: product.sourceName,
      brand: product.brand,
      brandOriginal: product.brandOriginal,
      character: specs.character,
      productLine: specs.productLine,
    }),
  };
  if (nameVariant) data.name = nameVariant.value;
  if (descriptionVariant) data.description = descriptionVariant.value;

  await db.product.update({ where: { id: productId }, data });

  return {
    name: nameVariant?.value ?? null,
    description: descriptionVariant?.value ?? null,
  };
}
