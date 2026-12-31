// GET /api/products — каталог с фильтрами.
// Контракт (worklog.md): JSON-массив товаров с вложенным category: { id, slug, name }
// и collections: [{ id, slug, name }] (коллекции — предустановленный фильтр).
// Параметры: category=<slug>, collection=<slug>, search=<q>,
// sort=popular|price_asc|price_desc|rating|new, featured=1, limit=N,
// line=<значение линейки> (полоса брендов), includeDrafts=1 (только админка:
// показывает и draft).
// Витрина по умолчанию отдаёт только Product со status = "published".
// search — регистронезависимо по name+description (в JS, т.к. SQLite contains
// чувствителен к регистру).
// POST /api/products — создание товара (CMS). Тело: { name, brand?, categoryId, price,
// oldPrice?, description, image, badge?, ageMin?, stock?, rating?, reviewsCount?,
// featured?, images?, collectionIds?, specs?, sourceCodes? }. images — массив фотографий галереи
// (контракт Task 12): при его наличии поле image игнорируется (главное фото
// выводится из набора), иначе — прежний контракт с обязательным image.
// collectionIds — id существующих коллекций (m:n; полный набор без дублей).
// specs — характеристики карточки (целиком; null очищает): сервер пересчитывает
// метрические габариты/вес из имперских. sourceCodes — коды площадок
// (Amazon/Target/Walmart/Mattel; только админка, витрина не читает).
// rating/reviewsCount передаёт только seed/API — в админке они не редактируются:
// без полей новый товар создаётся с rating 0 и 0 отзывов (будут рассчитаны
// автоматически из реальных отзывов покупателей системой отзывов).
// Ответ: 201 Product с category, images (orderBy sortOrder) и collections | 400 | 500.

import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  PUBLISHED,
  INCLUDE_DRAFTS_PARAM,
  shouldIncludeDrafts,
} from "@/lib/product-filters";
import { isAdminRequest, requireAdmin } from "@/lib/admin-auth";
import { normalizeProductSpecs } from "@/components/shop/types";
import { effectiveBadge } from "@/lib/product-badges";
import { buildSearchTerms } from "@/lib/translit";
import { matchesProductSearch } from "@/lib/search";
import { findProductIdsByFts } from "@/lib/search-index";
import { imageFileExists, parseProductInput, slugifyName } from "./_shared";

const SORT_ORDERS: Record<string, Prisma.ProductOrderByWithRelationInput[]> = {
  popular: [{ reviewsCount: "desc" }, { rating: "desc" }],
  price_asc: [{ price: "asc" }],
  price_desc: [{ price: "desc" }],
  rating: [{ rating: "desc" }, { reviewsCount: "desc" }],
  new: [{ createdAt: "desc" }],
};

export async function GET(request: NextRequest) {
  try {
    const params = new URL(request.url).searchParams;
    const category = params.get("category");
    const collection = params.get("collection");
    const line = (params.get("line") ?? "").trim();
    const search = (params.get("search") ?? "").trim();
    // Запрос пришёл из голосового поиска (см. Header → onSubmitSearch(text, "voice"))
    const voiceSearch = params.get("voice") === "1";
    const sort = params.get("sort") ?? "popular";
    const featured = params.get("featured") === "1";
    // Блоки шаблона главной: новинки (по таймеру), распродажа, ликвидация
    const newOnly = params.get("new") === "1";
    const saleOnly = params.get("sale") === "1";
    const clearanceOnly = params.get("clearance") === "1";
    // Расширенные фильтры каталога: цена от/до, наличие, «под заказ»
    const priceMin = Number.parseInt(params.get("priceMin") ?? "", 10);
    const priceMax = Number.parseInt(params.get("priceMax") ?? "", 10);
    const availableOnly = params.get("available") === "1";
    const orderableOnly = params.get("orderable") === "1";
    // includeDrafts=1 действует только для авторизованного админа; иначе — published
    const isAdmin = isAdminRequest(request);
    const includeDrafts =
      isAdmin && shouldIncludeDrafts(params.get(INCLUDE_DRAFTS_PARAM));
    // status=draft|published — админский фильтр. Без админской cookie параметр
    // игнорируется: витрина всегда видит только опубликованные товары.
    const statusParam = params.get("status");
    const adminStatus =
      isAdmin && (statusParam === "draft" || statusParam === "published")
        ? statusParam
        : null;
    const limitRaw = params.get("limit");
    const limit = limitRaw !== null ? Number.parseInt(limitRaw, 10) : Number.NaN;
    // ids=1,2,3 - точечная выборка по id (избранное, недавно просмотренные)
    const idsRaw = (params.get("ids") ?? "").trim();
    const ids = [
      ...new Set(
        idsRaw
          .split(",")
          .map((value) => Number.parseInt(value, 10))
          .filter((id) => Number.isInteger(id) && id > 0),
      ),
    ].slice(0, 200);

    const where: Prisma.ProductWhereInput = adminStatus
      ? { status: adminStatus }
      : includeDrafts
        ? {}
        : { ...PUBLISHED };
    if (category) {
      where.category = { slug: category };
    }
    if (collection) {
      // Товар, входящий в коллекцию (m:n через ProductCollection)
      where.collections = { some: { collection: { slug: collection } } };
    }
    if (featured) {
      where.featured = true;
    }
    if (clearanceOnly) {
      where.clearance = true;
    }
    if (saleOnly) {
      where.oldPrice = { not: null };
    }
    if (Number.isFinite(priceMin) || Number.isFinite(priceMax)) {
      where.price = {
        ...(Number.isFinite(priceMin) ? { gte: Math.max(0, priceMin) } : {}),
        ...(Number.isFinite(priceMax) ? { lte: Math.max(0, priceMax) } : {}),
      };
    }
    if (availableOnly) {
      where.stock = { gt: 0 };
    }
    if (orderableOnly) {
      where.orderable = true;
    }
    // ids=... с невалидными значениями даёт пусто, а не весь каталог
    if (idsRaw) {
      where.id = { in: ids };
    }

    // FTS5 отбирает кандидатов в SQLite; если индекс пуст/недоступен —
    // откатываемся на JS-матчер (опечатки, подстроки, старый индекс).
    const ftsIds = search ? await findProductIdsByFts(search) : null;
    const useJsSearch = search !== "" && (ftsIds === null || ftsIds.length === 0);
    if (search && ftsIds !== null && ftsIds.length > 0) {
      where.id = idsRaw
        ? { in: ids.filter((id) => ftsIds.includes(id)) }
        : { in: ftsIds };
    }

    const rows = await db.product.findMany({
      where,
      orderBy: SORT_ORDERS[sort] ?? SORT_ORDERS.popular,
      include: {
        category: { select: { id: true, slug: true, name: true } },
        collections: { select: { collection: { select: { id: true, slug: true, name: true } } } },
      },
    });

    // Связи m:n разворачиваются в плоский список { id, slug, name }
    let products = rows.map((product) => ({
      ...product,
      collections: product.collections.map((row) => row.collection),
    }));

    if (newOnly) {
      // Таймер новинки вычисляется в коде (badge new + newUntil)
      products = products.filter((product) => effectiveBadge(product) === "new");
    }
    if (saleOnly) {
      // Старая цена больше новой считается только здесь: SQL не сравнит колонки
      products = products.filter((product) => (product.oldPrice ?? 0) > product.price);
    }
    if (clearanceOnly) {
      products = products.filter((product) => product.clearance && product.stock > 0);
    }

    if (useJsSearch) {
      // RU/EN названия, частичное совпадение, опечатки (оба алфавита),
      // транслитерация и коды производителя/площадок.
      products = products.filter((product) => matchesProductSearch(product, search));
    }

    if (line) {
      // Фильтр полосы брендов: по «Линейке» из характеристик, без учёта регистра
      products = products.filter(
        (product) =>
          normalizeProductSpecs(product.specs).productLine.toLowerCase() === line.toLowerCase()
      );
    }

    if (Number.isInteger(limit) && limit > 0) {
      products = products.slice(0, limit);
    }

    if (voiceSearch && search) {
      // Лог голосовых запросов (текст и число найденных, без аудио и IP):
      // по промахам пополняем словарь хотвордов (bun run voice:context)
      console.info(
        "[voice-search]",
        JSON.stringify({ query: search, results: products.length }),
      );
    }

    return NextResponse.json(products);
  } catch (error) {
    console.error("GET /api/products:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}

// POST /api/products — создание товара с валидацией всех полей и генерацией slug
// (транслитерация RU→EN; при занятости — суффиксы -2…-99, иначе 500).
export async function POST(request: NextRequest) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const body = await request.json().catch(() => null);
    const parsed = parseProductInput(body, { partial: false });
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const data = parsed.data;

    // Категория должна существовать
    const category = await db.category.findUnique({
      where: { id: data.categoryId ?? 0 },
    });
    if (!category) {
      return NextResponse.json({ error: "Категория не найдена" }, { status: 400 });
    }

    // Коллекции должны существовать (передают полный набор без дублей)
    if (data.collectionIds !== undefined && data.collectionIds.length > 0) {
      const found = await db.collection.findMany({
        where: { id: { in: data.collectionIds } },
        select: { id: true },
      });
      if (found.length !== data.collectionIds.length) {
        return NextResponse.json({ error: "Коллекция не найдена" }, { status: 400 });
      }
    }

    // Фотографии: при переданном images проверяем каждый файл, а главное фото
    // выводим из набора; иначе — прежний контракт с обязательным image
    if (data.images) {
      for (const image of data.images) {
        if (!(await imageFileExists(image.url))) {
          return NextResponse.json({ error: "Фото не найдено" }, { status: 400 });
        }
      }
      data.image = data.images.find((image) => image.isMain)?.url ?? data.images[0].url;
    } else if (!data.image || !(await imageFileExists(data.image))) {
      // Файл фото должен существовать в public/images/<products|uploads>
      return NextResponse.json({ error: "Фото не найдено" }, { status: 400 });
    }

    // Уникальный slug: базовый из названия, при занятости — суффиксы -2…-99
    const base = slugifyName(data.name ?? "");
    let slug = "";
    if (!(await db.product.findUnique({ where: { slug: base } }))) {
      slug = base;
    } else {
      for (let suffix = 2; suffix <= 99; suffix += 1) {
        const candidate = `${base}-${suffix}`;
        if (!(await db.product.findUnique({ where: { slug: candidate } }))) {
          slug = candidate;
          break;
        }
      }
    }
    if (!slug) {
      console.error("POST /api/products: не найден свободный slug для:", base);
      return NextResponse.json(
        { error: "Не удалось сгенерировать уникальный адрес товара" },
        { status: 500 }
      );
    }

    // Строки ProductImage: переданный набор images либо единственная запись
    // по старому контракту (image); порядок массива задаёт sortOrder
    const imageRows = (data.images ?? [{ url: data.image ?? "", isMain: true }]).map(
      (image, index) => ({
        url: image.url,
        sortOrder: index,
        isMain: image.isMain,
      })
    );

    // Поисковый индекс строится из name/brand/brandOriginal + character/productLine
    const specsValue = normalizeProductSpecs(data.specs ?? "");

    const product = await db.product.create({
      data: {
        slug,
        name: data.name ?? "",
        brand: data.brand ?? "Zetashop",
        brandOriginal: data.brandOriginal ?? null,
        // Учётные EN-оригиналы и шиппер: витрина их не показывает
        sourceName: data.sourceName ?? null,
        lineOriginal: data.lineOriginal ?? null,
        characterOriginal: data.characterOriginal ?? null,
        shipperAvailable: data.shipperAvailable ?? false,
        description: data.description ?? "",
        price: data.price ?? 0,
        oldPrice: data.oldPrice ?? null,
        image: data.image ?? "",
        // Новая позиция по умолчанию «Новинка»: таймер 30 дней с момента добавления.
        badge: data.badge ?? "new",
        newUntil:
          (data.badge ?? "new") === "new" ? new Date(Date.now() + 30 * 86_400_000) : null,
        ageMin: data.ageMin ?? 3,
        stock: data.stock ?? 25,
        // Рейтинг и отзывы не задаются вручную из админки: у нового товара их
        // нет (0/0), заполнятся автоматически из реальных отзывов покупателей
        rating: data.rating ?? 0,
        reviewsCount: data.reviewsCount ?? 0,
        featured: data.featured ?? false,
        specs: data.specs ?? "",
        sourceCodes: data.sourceCodes ?? "",
        searchTerms: buildSearchTerms({
          name: data.name ?? "",
          sourceName: data.sourceName ?? undefined,
          brand: data.brand ?? "Zetashop",
          brandOriginal: data.brandOriginal ?? null,
          character: specsValue.character,
          productLine: specsValue.productLine,
        }),
        categoryId: category.id,
        // Товар, созданный вручную в CMS, сразу виден на витрине.
        // Черновики (status = "draft") создаёт только импортёр.
        status: PUBLISHED.status,
        images: { create: imageRows },
        collections: {
          create: (data.collectionIds ?? []).map((collectionId) => ({ collectionId })),
        },
      },
      include: {
        category: { select: { id: true, slug: true, name: true } },
        images: { orderBy: { sortOrder: "asc" }, select: { url: true, isMain: true } },
        collections: { select: { collection: { select: { id: true, slug: true, name: true } } } },
      },
    });

    return NextResponse.json(
      {
        ...product,
        collections: product.collections.map((row) => row.collection),
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/products:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
