// Коллекции товаров — предустановленный фильтр каталога (серии/тематики).
//
// GET /api/collections — список СО счётчиком товаров (товар может входить
// в несколько коллекций, поэтому count = число связей ProductCollection).
// Контракт: [{ id, slug, name, sort, count }] по sort asc.
// Витрина: count — только published; админка передаёт includeDrafts=1 — все.
//
// POST /api/collections — создание коллекции (CMS). Тело: { name (обязательно),
// slug?, sort? }. slug без поля генерируется из названия транслитерацией RU→EN
// (slugifyName из products/_shared); при занятости — суффиксы -2…-99; переданный
// slug должен быть свободен (иначе 400). sort по умолчанию — max(sort)+1.
// Ответ: 201 { id, slug, name, sort, count: 0 } | 400 | 500.
//
// PUT /api/collections — порядок коллекций в админке. Тело:
// { order: [id, …] } — перестановка ВСЕХ коллекций (каждая ровно один раз);
// sort = позиция в массиве (транзакция). Ответ: 200 — обновлённый список,
// как GET | 400 | 500.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import {
  PUBLISHED_PRODUCT_LINK,
  INCLUDE_DRAFTS_PARAM,
  shouldIncludeDrafts,
} from "@/lib/product-filters";
import { isAdminRequest, requireAdmin } from "@/lib/admin-auth";
import { slugifyName } from "../products/_shared";
import {
  validateCollectionName,
  validateCollectionSlug,
  validateCollectionSort,
} from "./_shared";

export async function GET(request: NextRequest) {
  try {
    // Витрина считает только опубликованные товары; админка (includeDrafts=1) — все
    const includeDrafts =
      isAdminRequest(request) &&
      shouldIncludeDrafts(
        request.nextUrl.searchParams.get(INCLUDE_DRAFTS_PARAM),
      );
    const collections = await db.collection.findMany({
      orderBy: { sort: "asc" },
      include: {
        _count: {
          select: {
            products: includeDrafts ? true : { where: PUBLISHED_PRODUCT_LINK },
          },
        },
      },
    });

    return NextResponse.json(
      collections.map((collection) => ({
        id: collection.id,
        slug: collection.slug,
        name: collection.name,
        sort: collection.sort,
        count: collection._count.products,
      }))
    );
  } catch (error) {
    console.error("GET /api/collections:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}

// POST /api/collections — создание коллекции с валидацией и генерацией slug
export async function POST(request: NextRequest) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const body = await request.json().catch(() => null);
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Некорректное тело запроса" }, { status: 400 });
    }
    const raw = body as Record<string, unknown>;

    const nameResult = validateCollectionName(raw.name);
    if (!nameResult.ok) {
      return NextResponse.json({ error: nameResult.error }, { status: 400 });
    }

    // slug: переданный — должен быть свободен; иначе генерация с суффиксами
    let slug: string;
    if (raw.slug !== undefined && raw.slug !== null && raw.slug !== "") {
      const slugResult = validateCollectionSlug(raw.slug);
      if (!slugResult.ok) {
        return NextResponse.json({ error: slugResult.error }, { status: 400 });
      }
      slug = slugResult.slug;
      if (await db.collection.findUnique({ where: { slug } })) {
        return NextResponse.json(
          { error: `Адрес «${slug}» уже занят другой коллекцией` },
          { status: 400 }
        );
      }
    } else {
      const base = slugifyName(nameResult.name);
      if (!(await db.collection.findUnique({ where: { slug: base } }))) {
        slug = base;
      } else {
        slug = "";
        for (let suffix = 2; suffix <= 99; suffix += 1) {
          const candidate = `${base}-${suffix}`;
          if (!(await db.collection.findUnique({ where: { slug: candidate } }))) {
            slug = candidate;
            break;
          }
        }
      }
      if (!slug) {
        console.error("POST /api/collections: не найден свободный slug для:", base);
        return NextResponse.json(
          { error: "Не удалось сгенерировать уникальный адрес коллекции" },
          { status: 500 }
        );
      }
    }

    // sort: переданный или max+1
    let sort: number;
    if (raw.sort !== undefined) {
      const sortResult = validateCollectionSort(raw.sort);
      if (!sortResult.ok) {
        return NextResponse.json({ error: sortResult.error }, { status: 400 });
      }
      sort = sortResult.sort;
    } else {
      const last = await db.collection.findFirst({
        orderBy: { sort: "desc" },
        select: { sort: true },
      });
      sort = (last?.sort ?? 0) + 1;
    }

    const collection = await db.collection.create({
      data: { name: nameResult.name, slug, sort },
    });

    return NextResponse.json(
      {
        id: collection.id,
        slug: collection.slug,
        name: collection.name,
        sort: collection.sort,
        count: 0,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/collections:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}

// PUT /api/collections — перестановка всех коллекций одним запросом
export async function PUT(request: NextRequest) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const body = await request.json().catch(() => null);
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Некорректное тело запроса" }, { status: 400 });
    }
    const raw = body as Record<string, unknown>;

    if (!Array.isArray(raw.order) || raw.order.length === 0) {
      return NextResponse.json(
        { error: "Поле order должно быть массивом id всех коллекций" },
        { status: 400 }
      );
    }
    const order = raw.order;
    if (
      order.some((id) => typeof id !== "number" || !Number.isInteger(id) || id < 1)
    ) {
      return NextResponse.json(
        { error: "order — массив целых id коллекций" },
        { status: 400 }
      );
    }

    // Ровно все существующие коллекции, без повторов
    const existing = await db.collection.findMany({ select: { id: true } });
    if (order.length !== existing.length) {
      return NextResponse.json(
        { error: "Передайте порядок всех коллекций — включая новые" },
        { status: 400 }
      );
    }
    const seen = new Set<number>();
    for (const id of order) {
      if (seen.has(id)) {
        return NextResponse.json(
          { error: "id в order не должны повторяться" },
          { status: 400 }
        );
      }
      seen.add(id);
    }
    for (const collection of existing) {
      if (!seen.has(collection.id)) {
        return NextResponse.json(
          { error: "В order должны быть все коллекции" },
          { status: 400 }
        );
      }
    }

    // sort = позиция (с 1, как в категориях); атомарно — транзакция
    await db.$transaction(
      order.map((id, index) =>
        db.collection.update({ where: { id }, data: { sort: index + 1 } }),
      ),
    );

    // Обновлённый список — тот же формат, что GET (ответ только для админки)
    const collections = await db.collection.findMany({
      orderBy: { sort: "asc" },
      include: { _count: { select: { products: true } } },
    });

    return NextResponse.json(
      collections.map((collection) => ({
        id: collection.id,
        slug: collection.slug,
        name: collection.name,
        sort: collection.sort,
        count: collection._count.products,
      }))
    );
  } catch (error) {
    console.error("PUT /api/collections:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
