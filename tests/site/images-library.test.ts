// Тесты библиотеки фото (CMS): обогащённый GET /api/images?meta=1 и
// DELETE /api/images — удаление только свободных файлов из uploads/.

import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { db } from "@/lib/db";

const tempRoot = mkdtempSync(path.join(tmpdir(), "kukla-library-"));

// publicDir() мокается ДО импорта route: route читает каталог на каждый вызов.
vi.mock("@/lib/public-dir", () => ({
  publicDir: () => tempRoot,
}));

import { GET as getImages, DELETE as deleteImages } from "@/app/api/images/route";

const ADMIN = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;

function request(url: string, method: "GET" | "DELETE", body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { cookie: ADMIN, "content-type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const UPLOADS = path.join(tempRoot, "images", "uploads");

async function seedDb(): Promise<void> {
  const category = await db.category.create({
    data: { slug: "lib-test", name: "Библиотека" },
  });
  const product = await db.product.create({
    data: {
      slug: "lib-test-product",
      name: "Тестовый товар библиотеки",
      description: "—",
      price: 1000,
      image: "/images/uploads/main-photo.webp",
      categoryId: category.id,
      images: {
        create: { url: "/images/uploads/used-photo.webp", sha256: "a".repeat(64), isMain: true },
      },
      sources: {
        create: {
          source: "mattel",
          url: "https://creations.mattel.com/products/test",
          status: "ok",
          photos: JSON.stringify([{ url: "/images/uploads/source-photo.webp", sha256: "b".repeat(64) }]),
        },
      },
    },
  });
  await db.siteSettings.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      heroBanners: JSON.stringify([
        { id: "b1", image: "/images/uploads/hero-banner.webp", title: "Баннер" },
        { id: "b2", image: "/images/hero/used-poster.webp", title: "Баннер 2" },
      ]),
    },
    update: {
      heroBanners: JSON.stringify([
        { id: "b1", image: "/images/uploads/hero-banner.webp", title: "Баннер" },
        { id: "b2", image: "/images/hero/used-poster.webp", title: "Баннер 2" },
      ]),
    },
  });
  return void product;
}

beforeEach(() => {
  mkdirSync(UPLOADS, { recursive: true });
  mkdirSync(path.join(tempRoot, "images", "products"), { recursive: true });
  mkdirSync(path.join(tempRoot, "images", "hero"), { recursive: true });
  for (const name of [
    "free-photo.webp",
    "used-photo.webp",
    "source-photo.webp",
    "main-photo.webp",
    "hero-banner.webp",
  ]) {
    writeFileSync(path.join(UPLOADS, name), `bytes:${name}`);
  }
  writeFileSync(path.join(tempRoot, "images", "products", "keep.webp"), "bytes:keep");
  writeFileSync(path.join(tempRoot, "images", "hero", "free-poster.webp"), "bytes:poster-free");
  writeFileSync(path.join(tempRoot, "images", "hero", "used-poster.webp"), "bytes:poster-used");
});

afterEach(async () => {
  // Файлы пересоздаются в beforeEach; после тестов удаления подчищаем temp.
  await db.productImage.deleteMany({});
  await db.productSource.deleteMany({});
  await db.product.deleteMany({});
  await db.category.deleteMany({});
});

describe("GET /api/images?meta=1", () => {
  it("без админской cookie → 401", async () => {
    const response = await getImages(
      new NextRequest("http://localhost:3000/api/images?meta=1", { headers: {} }),
    );
    expect(response.status).toBe(401);
  });

  it("обогащённый ответ: свободный файл без usedBy, занятые — с именем товара", async () => {
    await seedDb();

    const response = await getImages(
      request("http://localhost:3000/api/images?meta=1", "GET"),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      images: { url: string; addedAt: string; usedBy: string | null }[];
    };

    const byName = new Map(body.images.map((image) => [path.basename(image.url), image]));
    expect(byName.get("free-photo.webp")?.usedBy).toBeNull();
    expect(byName.get("used-photo.webp")?.usedBy).toBe("Тестовый товар библиотеки");
    expect(byName.get("source-photo.webp")?.usedBy).toBe("Тестовый товар библиотеки");
    expect(byName.get("main-photo.webp")?.usedBy).toBe("Тестовый товар библиотеки");
    expect(byName.get("hero-banner.webp")?.usedBy).toBe("Баннер главной");
    expect(typeof byName.get("free-photo.webp")?.addedAt).toBe("string");
  });
});

describe("DELETE /api/images", () => {
  it("без админской cookie → 401", async () => {
    const response = await deleteImages(
      new NextRequest("http://localhost:3000/api/images", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ names: ["uploads/free-photo.webp"] }),
      }),
    );
    expect(response.status).toBe(401);
  });

  it("свободный файл удаляется, занятый — пропускается с причиной", async () => {
    await seedDb();

    const response = await deleteImages(
      request("http://localhost:3000/api/images", "DELETE", {
        names: [
          "uploads/free-photo.webp",
          "uploads/used-photo.webp",
          "products/keep.webp",
          "uploads/missing.webp",
        ],
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      deleted: number;
      skipped: { name: string; reason: string }[];
    };

    expect(body.deleted).toBe(1);
    expect(existsSync(path.join(UPLOADS, "free-photo.webp"))).toBe(false);

    const reasons = new Map(body.skipped.map((item) => [item.name, item.reason]));
    expect(reasons.get("uploads/used-photo.webp")).toBe("in_use");
    expect(reasons.get("products/keep.webp")).toBe("not_library");
    expect(reasons.get("uploads/missing.webp")).toBe("not_found");
    expect(existsSync(path.join(UPLOADS, "used-photo.webp"))).toBe(true);
  });

  it("постеры баннеров (hero): свободный удаляется, назначенный баннеру — занят", async () => {
    await seedDb();

    const response = await deleteImages(
      request("http://localhost:3000/api/images", "DELETE", {
        names: ["hero/free-poster.webp", "hero/used-poster.webp"],
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      deleted: number;
      skipped: { name: string; reason: string }[];
    };

    expect(body.deleted).toBe(1);
    expect(existsSync(path.join(tempRoot, "images", "hero", "free-poster.webp"))).toBe(false);

    const reasons = new Map(body.skipped.map((item) => [item.name, item.reason]));
    // used-poster.webp назначен баннеру в heroBanners — сервер его защищает.
    expect(reasons.get("hero/used-poster.webp")).toBe("in_use");
    expect(existsSync(path.join(tempRoot, "images", "hero", "used-poster.webp"))).toBe(true);
  });

  it("файл баннера главной — занят, не удаляется", async () => {
    await seedDb();

    const response = await deleteImages(
      request("http://localhost:3000/api/images", "DELETE", {
        names: ["uploads/hero-banner.webp", "uploads/source-photo.webp", "uploads/main-photo.webp"],
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { deleted: number; skipped: { reason: string }[] };

    expect(body.deleted).toBe(0);
    expect(body.skipped.every((item) => item.reason === "in_use")).toBe(true);
  });

  it("картинка категории считается занятой и не удаляется", async () => {
    writeFileSync(path.join(UPLOADS, "category-photo.webp"), "x");
    const category = await db.category.create({
      data: {
        slug: `lib-cat-${Math.floor(Math.random() * 1e9)}`,
        name: "Категория библиотеки",
        image: "/images/uploads/category-photo.webp",
      },
    });

    try {
      const response = await deleteImages(
        request("http://localhost:3000/api/images", "DELETE", {
          names: ["uploads/category-photo.webp"],
        }),
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        deleted: number;
        skipped: { name: string; reason: string }[];
      };
      expect(body.deleted).toBe(0);
      expect(body.skipped[0]).toEqual({ name: "uploads/category-photo.webp", reason: "in_use" });
      expect(existsSync(path.join(UPLOADS, "category-photo.webp"))).toBe(true);
    } finally {
      await db.category.delete({ where: { id: category.id } });
    }
  });

  it("некорректное тело → 400", async () => {
    const response = await deleteImages(
      request("http://localhost:3000/api/images", "DELETE", { names: "nope" }),
    );
    expect(response.status).toBe(400);
  });
});
