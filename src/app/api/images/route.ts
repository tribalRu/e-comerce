// GET /api/images — список фото для менеджеров изображений (CMS).
// Доступен только администратору: маршрут отдаёт имена файлов на диске.
// По умолчанию объединяет два каталога: public/images/products и
// public/images/uploads (отсутствующий каталог не ошибка — просто пропускается).
// Параметр ?dir=hero — только постеры баннера из public/images/hero.
//
// ?meta=1 — обогащённый ответ для библиотеки фото:
//   { images: [{ url, addedAt, usedBy }], total }
// usedBy — имя потребителя файла (товар/баннер главной) или null (сирота).
//
// DELETE /api/images — удаление файлов-сирот из uploads/. Тело:
// { names: ["uploads/<файл>", …] }. Перед удалением сервер перепроверяет
// ссылки (защита от гонки, пока модалка открыта); занятые/чужие/несуществующие
// пропускаются с причиной. Ответ: { deleted, skipped: [{ name, reason }] }.
//
// Фильтр по расширению: png / jpg / jpeg / webp / avif / gif (без учёта регистра).

import { NextResponse, type NextRequest } from "next/server";
import { readdir, stat, unlink } from "fs/promises";
import path from "path";
import { z } from "zod";
import { isAdminRequest } from "@/lib/admin-auth";
import { publicDir } from "@/lib/public-dir";
import { db } from "@/lib/db";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";

const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|avif|gif)$/i;

// Каталоги с фото (внутри public/images)
const PRODUCT_DIRS = ["products", "uploads"] as const;

export async function GET(request: NextRequest) {
  try {
    // Список файлов на диске — только для админки
    if (!isAdminAllowed(request)) {
      return publicEdgeNotFound();
    }
    if (!isAdminRequest(request)) {
      return NextResponse.json(
        { error: "Требуется авторизация администратора" },
        { status: 401 }
      );
    }

    const dir = request.nextUrl.searchParams.get("dir");
    const withMeta = request.nextUrl.searchParams.get("meta") === "1";

    // ?dir=hero — только постеры баннера
    const dirs: readonly string[] = dir === "hero" ? ["hero"] : PRODUCT_DIRS;

    const images: string[] = [];
    const fullPath = new Map<string, string>();

    for (const dirName of dirs) {
      try {
        const entries = await readdir(
          path.join(publicDir(), "images", dirName),
          { withFileTypes: true }
        );
        for (const entry of entries) {
          if (entry.isFile() && IMAGE_EXTENSIONS.test(entry.name)) {
            const url = `/images/${dirName}/${entry.name}`;
            images.push(url);
            fullPath.set(url, path.join(publicDir(), "images", dirName, entry.name));
          }
        }
      } catch {
        // Каталога ещё нет (например, uploads до первой загрузки) — пропускаем
      }
    }

    images.sort();

    if (!withMeta) {
      return NextResponse.json(images, { headers: { "cache-control": "no-store" } });
    }

    // addedAt — mtime файла (дата добавления/обновления в библиотеке)
    const addedAt = new Map<string, string>();
    await Promise.all(
      images.map(async (url) => {
        try {
          const stats = await stat(fullPath.get(url)!);
          addedAt.set(url, stats.mtime.toISOString());
        } catch {
          addedAt.set(url, new Date(0).toISOString());
        }
      }),
    );

    const usage = await collectUsage();
    return NextResponse.json(
      {
        images: images.map((url) => ({
          url,
          addedAt: addedAt.get(url) ?? new Date(0).toISOString(),
          usedBy: usage.get(url) ?? null,
        })),
        total: images.length,
      },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (error) {
    console.error("GET /api/images:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500 }
    );
  }
}

// --- Использование файлов ----------------------------------------------------

const HERO_LABEL = "Баннер главной";

/**
 * Map «URL файла → кто использует». Источники ссылок: галерея товаров,
 * главные фото, фото вариантов источников (ProductSource.photos), баннеры
 * главной (SiteSettings.heroImage + heroBanners[].image).
 */
async function collectUsage(): Promise<Map<string, string>> {
  const usage = new Map<string, string>();
  const put = (url: string, owner: string) => {
    if (typeof url !== "string" || !url.startsWith("/images/")) return;
    if (!usage.has(url)) usage.set(url, owner);
  };

  const products = await db.product.findMany({
    select: {
      name: true,
      image: true,
      images: { select: { url: true } },
      sources: { select: { photos: true } },
    },
  });
  for (const product of products) {
    put(product.image, product.name);
    for (const image of product.images) put(image.url, product.name);
    for (const source of product.sources) {
      try {
        const photos = JSON.parse(source.photos) as { url?: unknown }[];
        for (const photo of Array.isArray(photos) ? photos : []) {
          if (typeof photo?.url === "string") put(photo.url, product.name);
        }
      } catch {
        // Битый JSON вариантов — не блокируем библиотеку
      }
    }
  }

  // Плитки категорий на главной тоже ссылаются на файлы библиотеки.
  const categories = await db.category.findMany({
    select: { name: true, image: true },
  });
  for (const category of categories) {
    put(category.image, `Категория «${category.name}»`);
  }

  const settings = await db.siteSettings.findUnique({
    where: { id: 1 },
    select: { heroImage: true, heroBanners: true },
  });
  if (settings) {
    put(settings.heroImage, HERO_LABEL);
    try {
      const banners = JSON.parse(settings.heroBanners) as { image?: unknown }[];
      for (const banner of Array.isArray(banners) ? banners : []) {
        if (typeof banner?.image === "string") put(banner.image, HERO_LABEL);
      }
    } catch {
      // Битый JSON баннеров — не блокируем библиотеку
    }
  }

  return usage;
}

// --- DELETE -------------------------------------------------------------------

const deleteSchema = z.object({
  names: z.array(z.string().trim().min(1).max(200)).min(1).max(200),
});

// Каталоги библиотеки, файлы которых можно удалять (products/ — ручные
// старые фото, их не трогаем).
const DELETABLE_DIRS = ["uploads", "hero"] as const;

export async function DELETE(request: NextRequest) {
  try {
    if (!isAdminAllowed(request)) {
      return publicEdgeNotFound();
    }
    if (!isAdminRequest(request)) {
      return NextResponse.json(
        { error: "Требуется авторизация администратора" },
        { status: 401 }
      );
    }

    const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Ожидается тело { names: string[] }" },
        { status: 400 }
      );
    }

    // Ссылки перепроверяются непосредственно перед удалением: пока модалка
    // открыта, файл могли привязать к товару или баннеру из другого окна.
    const usage = await collectUsage();

    let deleted = 0;
    const skipped: { name: string; reason: string }[] = [];

    for (const raw of parsed.data.names) {
      const normalized = path.posix.normalize(raw);
      const dir = normalized.split("/")[0] ?? "";
      const base = path.basename(normalized);
      if (
        !((DELETABLE_DIRS as readonly string[]).includes(dir)) ||
        path.posix.join(dir, base) !== normalized ||
        !IMAGE_EXTENSIONS.test(base)
      ) {
        // basename отсекает «../» и вложенность: удаляются только плоские
        // файлы разрешённых каталогов библиотеки.
        skipped.push({ name: raw, reason: "not_library" });
        continue;
      }

      const url = `/images/${dir}/${base}`;
      if (usage.has(url)) {
        skipped.push({ name: raw, reason: "in_use" });
        continue;
      }

      const filePath = path.join(publicDir(), "images", dir, base);
      try {
        await unlink(filePath);
        deleted += 1;
      } catch {
        skipped.push({ name: raw, reason: "not_found" });
      }
    }

    return NextResponse.json({ deleted, skipped }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("DELETE /api/images:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500 }
    );
  }
}
