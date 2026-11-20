import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { imageFileExists } from "@/app/api/products/_shared";

/**
 * POST /api/products/[id]/publish — опубликовать черновик импорта.
 *
 * Проверки собираются все сразу; при нарушениях — 422 с массивом checks.
 * Нулевой stock не блокирует публикацию, а возвращается warning'ом.
 * Статус меняется условным UPDATE (where status = "draft"), поэтому два
 * параллельных запроса не опубликуют товар дважды.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PRODUCT_INCLUDE = {
  category: { select: { id: true, slug: true, name: true } },
  images: { orderBy: { sortOrder: "asc" as const }, select: { url: true, isMain: true } },
  collections: { select: { collection: { select: { id: true, slug: true, name: true } } } },
} as const;

interface CheckFailure {
  field: string;
  message: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id } = await params;
  const productId = /^\d+$/.test(id) ? Number.parseInt(id, 10) : Number.NaN;
  if (!Number.isInteger(productId) || productId < 1) {
    return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
  }

  const product = await db.product.findUnique({
    where: { id: productId },
    include: PRODUCT_INCLUDE,
  });
  if (!product) {
    return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
  }

  if (product.status === "published") {
    return NextResponse.json({
      alreadyPublished: true,
      product: withCollections(product),
      warnings: [],
    });
  }

  const checks = await collectChecks(product);
  if (checks.length > 0) {
    return NextResponse.json(
      {
        error: {
          code: "PUBLISH_CHECKS_FAILED",
          message: "Товар не прошёл проверки перед публикацией",
          checks,
        },
      },
      { status: 422 },
    );
  }

  const updated = await db.product.updateMany({
    where: { id: productId, status: "draft" },
    data: { status: "published" },
  });

  if (updated.count === 0) {
    // Параллельный запрос уже опубликовал товар.
    const current = await db.product.findUnique({
      where: { id: productId },
      include: PRODUCT_INCLUDE,
    });

    if (current?.status === "published") {
      return NextResponse.json({
        alreadyPublished: true,
        product: withCollections(current),
        warnings: [],
      });
    }

    return NextResponse.json(
      { error: "Не удалось опубликовать товар" },
      { status: 409 },
    );
  }

  const published = await db.product.findUnique({
    where: { id: productId },
    include: PRODUCT_INCLUDE,
  });

  if (!published) {
    return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
  }

  const warnings: CheckFailure[] =
    published.stock === 0
      ? [{ field: "stock", message: "Товар опубликован с нулевым остатком" }]
      : [];

  return NextResponse.json({
    alreadyPublished: false,
    product: withCollections(published),
    warnings,
  });
}

async function collectChecks(product: {
  status: string;
  price: number;
  image: string;
  description: string;
  category: { slug: string } | null;
  images: { url: string }[];
}): Promise<CheckFailure[]> {
  const checks: CheckFailure[] = [];

  if (product.status !== "draft") {
    checks.push({
      field: "status",
      message: "Опубликовать можно только черновик",
    });
  }

  if (!Number.isInteger(product.price) || product.price <= 0) {
    checks.push({ field: "price", message: "Укажите цену больше нуля" });
  }

  if (!product.image || product.image.trim() === "") {
    checks.push({ field: "image", message: "Не выбрано главное фото" });
  }

  if (product.images.length === 0) {
    checks.push({
      field: "images",
      message: "У товара нет ни одного изображения",
    });
  }

  for (const image of product.images) {
    if (image.url.startsWith("/images/") && !(await imageFileExists(image.url))) {
      checks.push({
        field: "images",
        message: `Файл изображения не найден: ${image.url}`,
      });
      break;
    }
  }

  if (product.description.trim() === "") {
    checks.push({ field: "description", message: "Добавьте описание товара" });
  }

  if (!product.category) {
    checks.push({ field: "categoryId", message: "Категория не найдена" });
  } else if (product.category.slug === "imported") {
    checks.push({
      field: "categoryId",
      message: "Выберите категорию вместо «Импорт»",
    });
  }

  return checks;
}

function withCollections<
  T extends {
    collections: { collection: { id: number; slug: string; name: string } }[];
  },
>(product: T): Omit<T, "collections"> & { collections: { id: number; slug: string; name: string }[] } {
  const { collections, ...rest } = product;
  return { ...rest, collections: collections.map((row) => row.collection) };
}
