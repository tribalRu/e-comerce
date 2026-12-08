// POST /api/products/[id]/sources/[sourceId]/create-product — создать
// отдельный черновик-товар из варианта источника. Каждая кукла линейки
// продаётся отдельно, поэтому вариант разносится в свою карточку вручную.
//
// Копируются имя, описание и фото варианта; sourceUrl = URL строки источника
// (у вариантов с якорем #... он уникален), sourceSite = площадка источника.
// Если товар с таким sourceUrl уже существует, возвращается он (existed: true)
// — повторный клик не создаёт дубль.

import { NextResponse, type NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { proxyError } from "@/app/api/importer/_shared";
import { slugifyName } from "@/app/api/products/_shared";
import { buildSearchTerms } from "@/lib/translit";

const IMPORTED_CATEGORY_SLUG = "imported";
const IMPORTED_CATEGORY_NAME = "Импорт";
const IMPORTED_CATEGORY_SORT = 999;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; sourceId: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id, sourceId } = await params;
  const productId = Number(id);
  const variantId = Number(sourceId);
  if (
    !/^\d+$/.test(id) ||
    !/^\d+$/.test(sourceId) ||
    !Number.isSafeInteger(productId) ||
    !Number.isSafeInteger(variantId) ||
    productId <= 0 ||
    variantId <= 0
  ) {
    return proxyError(400, "VALIDATION_ERROR", "id должны быть положительными целыми числами");
  }

  try {
    const row = await db.productSource.findFirst({ where: { id: variantId, productId } });
    if (!row) {
      return proxyError(404, "NOT_FOUND", "Ссылка на источник не найдена");
    }
    if (row.source === "translation") {
      return proxyError(400, "VALIDATION_ERROR", "Вариант перевода не создаёт товар");
    }

    const name = row.name?.trim() ?? "";
    if (!name) {
      return proxyError(
        400,
        "VALIDATION_ERROR",
        "У варианта нет названия — сначала нажмите «Разнести»",
      );
    }

    // Идемпотентность: тот же источник уже разнесён в товар.
    const existing = await db.product.findUnique({
      where: { sourceUrl: row.url },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json({ productId: existing.id, existed: true });
    }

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

    // Фото варианта: только корректные записи (url + sha256 + sourceUrl).
    const rawPhotos = (() => {
      try {
        const parsed: unknown = JSON.parse(row.photos);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    })() as { url?: unknown; sha256?: unknown; sourceUrl?: unknown }[];
    const photos = rawPhotos
      .filter(
        (photo): photo is { url: string; sha256: string; sourceUrl: string } =>
          typeof photo.url === "string" &&
          /^[a-f0-9]{64}$/.test(String(photo.sha256)) &&
          typeof photo.sourceUrl === "string",
      )
      .map((photo) => ({ url: photo.url, sha256: photo.sha256, sourceUrl: photo.sourceUrl }));

    const description = row.description ?? "";
    const slugBase = slugifyName(name);
    const urlHash = createHash("sha256")
      .update(`${row.url}#${row.id}`)
      .digest("hex")
      .slice(0, 8);
    let slug = `${slugBase}-${urlHash}`;
    if (await db.product.findUnique({ where: { slug }, select: { id: true } })) {
      slug = `${slugBase}-${urlHash}-${row.id}`;
    }

    const product = await db.product.create({
      data: {
        slug,
        name,
        description,
        price: 0,
        image: photos[0]?.url ?? "",
        stock: 0,
        brand: "Zetashop",
        status: "draft",
        categoryId: category.id,
        sourceUrl: row.url,
        sourceSite: row.source,
        sourceName: name,
        sourceDescription: description,
        searchTerms: buildSearchTerms({ name }),
        ...(photos.length > 0
          ? {
              images: {
                create: photos.map((photo, index) => ({
                  url: photo.url,
                  sha256: photo.sha256,
                  sourceUrl: photo.sourceUrl,
                  sortOrder: index,
                  isMain: index === 0,
                })),
              },
            }
          : {}),
      },
      select: { id: true },
    });

    return NextResponse.json({ productId: product.id, existed: false }, { status: 201 });
  } catch (error) {
    console.error("POST /api/products/[id]/sources/[sourceId]/create-product:", error);
    return proxyError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
  }
}
