// GET /api/products/[id] — товар по числовому id.
// Витрина: только status = "published" (иначе 404). Админка передаёт
// includeDrafts=1 и видит черновики импорта.
// Контракт (worklog.md): Product с вложенными category и images (orderBy sortOrder,
// select url/isMain). Для старых товаров без записей ProductImage — фолбэк
// images: [{ url: product.image, isMain: true }] — у товара без фото массив пустой.
// | 404 { error: "Товар не найден" }.
// PUT /api/products/[id] — обновление товара (CMS): те же поля, что POST, но все
// опциональны; slug не изменяется. images — полная замена набора фотографий
// (в транзакции: update + deleteMany + createMany); image без images — замена
// набора единственной записью { url: image, isMain: true }. collectionIds —
// полная замена набора коллекций (m:n): старые связи удаления + новые создания.
// specs/sourceCodes — полная замена JSON-строк характеристик и кодов площадок
// (null — очистить); specs пересчитывает метрические единицы из имперских.
// Ответ: Product с category, images и collections | 404 | 400.
// DELETE /api/products/[id] — удаление товара: CartItem и ProductImage удаляются
// каскадом, но товар в заказах удалить нельзя (внешний ключ OrderItem) → 409.
// Ответ: { ok: true } | 404 | 409.

import { NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  PUBLISHED,
  INCLUDE_DRAFTS_PARAM,
  shouldIncludeDrafts,
} from "@/lib/product-filters";
import { isAdminRequest, requireAdmin } from "@/lib/admin-auth";
import { normalizeProductSpecs } from "@/components/shop/types";
import { buildSearchTerms } from "@/lib/translit";
import {
  ensureImportSourceRow,
  toProductSourceInfo,
} from "@/lib/product-source-rows";
import type { ProductSourceInfo } from "@/lib/product-sources";
import { imageFileExists, parseProductInput } from "../_shared";

// Общий include для ответов: категория + фотографии галереи по порядку +
// коллекции (m:n; разворачиваются в плоский список ниже)
const PRODUCT_INCLUDE = {
  category: { select: { id: true, slug: true, name: true } },
  images: { orderBy: { sortOrder: "asc" }, select: { url: true, isMain: true, isHover: true } },
  collections: { select: { collection: { select: { id: true, slug: true, name: true } } } },
} as const;

// Разворачивает связи m:n в плоский список { id, slug, name }
function withCollections<T extends { collections: { collection: { id: number; slug: string; name: string } }[] }>(
  product: T
): Omit<T, "collections"> & { collections: { id: number; slug: string; name: string }[] } {
  const { collections, ...rest } = product;
  return { ...rest, collections: collections.map((row) => row.collection) };
}

// Ответ зависит от админской cookie, а для админа GET ещё и пишет в БД
// (ленивое создание строки ссылки импорта) — кэшировать его нельзя.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const productId = /^\d+$/.test(id) ? Number.parseInt(id, 10) : Number.NaN;

    if (!Number.isInteger(productId) || productId < 1) {
      return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
    }

    // includeDrafts=1 действует только для авторизованного админа
    const isAdmin = isAdminRequest(request);
    const includeDrafts =
      isAdmin &&
      shouldIncludeDrafts(
        request.nextUrl.searchParams.get(INCLUDE_DRAFTS_PARAM),
      );

    const product = await db.product.findFirst({
      where: includeDrafts ? { id: productId } : { id: productId, ...PUBLISHED },
      include: PRODUCT_INCLUDE,
    });

    if (!product) {
      return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
    }

    // Варианты источников видит только админка. Ссылка импорта (Product.sourceUrl)
    // попадает в список лениво: без неё импортированная карточка без других
    // ссылок не участвовала бы в сборе.
    let sources: ProductSourceInfo[] | undefined;
    if (isAdmin) {
      await ensureImportSourceRow(productId);
      const rows = await db.productSource.findMany({
        where: { productId },
        orderBy: { id: "asc" },
      });
      sources = rows.map(toProductSourceInfo);
    }

    const body = { ...withCollections(product), ...(sources ? { sources } : {}) };
    // Админский ответ не кэшируем (в нём варианты источников и он меняется
    // после каждого сбора); публичный контракт ответа не меняем.
    const headers = sources ? { "cache-control": "no-store" } : undefined;

    // Старые товары без записей ProductImage: фолбэк — единственное главное фото.
    // У товара без фото image пустой — тогда и галерея пустая: иначе в форме
    // появляется «фантомное» фото без src, помеченное главным.
    if (product.images.length === 0) {
      return NextResponse.json(
        {
          ...body,
          images: product.image ? [{ url: product.image, isMain: true }] : [],
        },
        { headers },
      );
    }

    return NextResponse.json(body, { headers });
  } catch (error) {
    console.error("GET /api/products/[id]:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}

// PUT /api/products/[id] — частичное обновление товара (валидируются только
// переданные поля); images/image — полная замена набора фотографий
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const { id } = await params;
    const productId = /^\d+$/.test(id) ? Number.parseInt(id, 10) : Number.NaN;

    if (!Number.isInteger(productId) || productId < 1) {
      return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
    }

    const existing = await db.product.findUnique({
      where: { id: productId },
      include: PRODUCT_INCLUDE,
    });
    if (!existing) {
      return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const parsed = parseProductInput(body, {
      partial: true,
      currentPrice: existing.price,
      draft: existing.status === "draft",
    });
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const data = parsed.data;

    // Таймер «Новинки»: ручная установка бейджа new перезапускает 30 дней,
    // снятие бейджа сбрасывает срок (истёкший таймер скрывает бейдж сам).
    if (data.badge !== undefined) {
      if (data.badge === "new") {
        if (existing.badge !== "new") data.newUntil = new Date(Date.now() + 30 * 86_400_000);
      } else {
        data.newUntil = null;
      }
    }

    // Категория должна существовать
    if (data.categoryId !== undefined) {
      const category = await db.category.findUnique({
        where: { id: data.categoryId },
      });
      if (!category) {
        return NextResponse.json({ error: "Категория не найдена" }, { status: 400 });
      }
    }

    // Коллекции должны существовать
    if (data.collectionIds !== undefined && data.collectionIds.length > 0) {
      const found = await db.collection.findMany({
        where: { id: { in: data.collectionIds } },
        select: { id: true },
      });
      if (found.length !== data.collectionIds.length) {
        return NextResponse.json({ error: "Коллекция не найдена" }, { status: 400 });
      }
    }

    // Файл фото должен существовать (проверка для image, переданного без images)
    if (data.image !== undefined && !(await imageFileExists(data.image))) {
      return NextResponse.json({ error: "Фото не найдено" }, { status: 400 });
    }

    // Новый набор фотографий (полная замена): images — массив записей;
    // image без images — единственная запись { url, isMain: true }.
    // sha256 и sourceUrl не приходят из браузера: сохраняем их у тех же url,
    // чтобы refresh не терял дедупликацию и защиту от повторной загрузки.
    let imageRows:
      | {
          url: string;
          sortOrder: number;
          isMain: boolean;
          isHover: boolean;
          sha256: string | null;
          sourceUrl: string | null;
        }[]
      | null = null;
    if (data.images !== undefined) {
      // Каждый файл из набора должен существовать
      for (const image of data.images) {
        if (!(await imageFileExists(image.url))) {
          return NextResponse.json({ error: "Фото не найдено" }, { status: 400 });
        }
      }

      const existingImages = await db.productImage.findMany({
        where: { productId },
        select: { url: true, sha256: true, sourceUrl: true },
      });
      const sourceByUrl = new Map(
        existingImages.map((image) => [image.url, image]),
      );

      // Главное фото товара синхронизируем с набором; пустой набор очищает его
      data.image =
        data.images.find((image) => image.isMain)?.url ??
        data.images[0]?.url ??
        "";
      imageRows = data.images.map((image, index) => ({
        url: image.url,
        sortOrder: index,
        isMain: image.isMain,
        isHover: image.isHover,
        sha256: sourceByUrl.get(image.url)?.sha256 ?? null,
        sourceUrl: sourceByUrl.get(image.url)?.sourceUrl ?? null,
      }));
    } else if (data.image !== undefined) {
      imageRows = [
        {
          url: data.image,
          sortOrder: 0,
          isMain: true,
          isHover: false,
          sha256: null,
          sourceUrl: null,
        },
      ];
    }

    // Пустое тело — просто возвращаем текущее состояние товара
    if (imageRows === null && Object.keys(data).length === 0) {
      // Старые товары без записей ProductImage: фолбэк из главного фото
      // (у товара без фото главного фото нет — галерея пустая).
      if (existing.images.length === 0) {
        return NextResponse.json({
          ...withCollections(existing),
          images: existing.image ? [{ url: existing.image, isMain: true }] : [],
        });
      }
      return NextResponse.json(withCollections(existing));
    }

    // Скалярные поля товара (фотографии и коллекции обновляются отдельно)
    const { images: _images, collectionIds, ...productData } = data;

    // Поисковый индекс пересобирается, если изменилось хоть одно из полей,
    // из которых он строится (name/brand/brandOriginal/specs → character, line)
    let searchTerms: string | undefined;
    if (
      data.name !== undefined ||
      data.sourceName !== undefined ||
      data.brand !== undefined ||
      data.brandOriginal !== undefined ||
      data.specs !== undefined
    ) {
      const specsValue = normalizeProductSpecs(data.specs ?? existing.specs);
      searchTerms = buildSearchTerms({
        name: data.name ?? existing.name,
        sourceName: data.sourceName ?? existing.sourceName,
        brand: data.brand ?? existing.brand,
        brandOriginal:
          data.brandOriginal !== undefined ? data.brandOriginal : existing.brandOriginal,
        character: specsValue.character,
        productLine: specsValue.productLine,
      });
    }

    // Полная замена набора коллекций (m:n): снять старые связи и создать новые
    const collectionReplace = [
      db.productCollection.deleteMany({ where: { productId } }),
      ...(collectionIds && collectionIds.length > 0
        ? [
            db.productCollection.createMany({
              data: collectionIds.map((collectionId) => ({ productId, collectionId })),
            }),
          ]
        : []),
    ];

    if (imageRows === null) {
      // Обычное обновление: скалярные поля + (при передаче) замена коллекций
      await db.$transaction([
        db.product.update({
          where: { id: productId },
          data:
            searchTerms !== undefined ? { ...productData, searchTerms } : productData,
        }),
        ...collectionReplace,
      ]);
      const product = await db.product.findUnique({
        where: { id: productId },
        include: PRODUCT_INCLUDE,
      });
      if (!product) {
        return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
      }
      return NextResponse.json(withCollections(product));
    }

    // Полная замена набора фотографий — атомарно в транзакции:
    // обновление полей (включая главное фото) + удаление старых записей +
    // создание новых; вместе с ними — замена коллекций, если передана
    await db.$transaction([
      db.product.update({
        where: { id: productId },
        data:
          searchTerms !== undefined ? { ...productData, searchTerms } : productData,
      }),
      ...collectionReplace,
      db.productImage.deleteMany({ where: { productId } }),
      db.productImage.createMany({
        data: imageRows.map((row) => ({ ...row, productId })),
      }),
    ]);

    // Свежее состояние товара после замены набора
    const product = await db.product.findUnique({
      where: { id: productId },
      include: PRODUCT_INCLUDE,
    });
    if (!product) {
      return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
    }

    return NextResponse.json(withCollections(product));
  } catch (error) {
    console.error("PUT /api/products/[id]:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}

// DELETE /api/products/[id] — удаление товара (при ошибке внешнего ключа — 409)
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const { id } = await params;
    const productId = /^\d+$/.test(id) ? Number.parseInt(id, 10) : Number.NaN;

    if (!Number.isInteger(productId) || productId < 1) {
      return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
    }

    const existing = await db.product.findUnique({
      where: { id: productId },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
    }

    try {
      // CartItem и ProductImage удалятся каскадом; OrderItem держит внешний ключ
      await db.product.delete({ where: { id: productId } });
    } catch (deleteError) {
      const isForeignKeyError =
        (deleteError instanceof Prisma.PrismaClientKnownRequestError &&
          deleteError.code === "P2003") ||
        String(deleteError).includes("FOREIGN KEY");
      if (isForeignKeyError) {
        return NextResponse.json(
          { error: "Нельзя удалить товар, который уже есть в заказах" },
          { status: 409 }
        );
      }
      throw deleteError;
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/products/[id]:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
