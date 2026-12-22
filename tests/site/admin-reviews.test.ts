// Админка отзывов: список и безвозвратное удаление вместе с фото.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { GET as ADMIN_GET } from "@/app/api/admin/reviews/route";
import { GET as AUTHORS_GET } from "@/app/api/admin/reviews/authors/route";
import { DELETE as ADMIN_DELETE } from "@/app/api/admin/reviews/[id]/route";

const ORIGIN = "http://localhost:3000";
const publicDir = fs.mkdtempSync(path.join(os.tmpdir(), "admin-reviews-public-"));
const previousPublicDir = process.env.PUBLIC_DIR;

let userId = "";
let productId = 0;
let categoryId = 0;
let reviewId = 0;
const photoPath = "/images/uploads/reviews/test-review-photo.webp";

function adminRequest(
  requestPath: string,
  method: string,
  options: { cookie?: boolean; origin?: boolean } = {},
): NextRequest {
  const headers: Record<string, string> = { host: "localhost:3000" };
  if (options.cookie !== false) {
    headers.cookie = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;
  }
  if (options.origin !== false) headers.origin = ORIGIN;
  return new NextRequest(`${ORIGIN}${requestPath}`, { method, headers });
}

beforeAll(async () => {
  process.env.PUBLIC_DIR = publicDir;
  const photoFile = path.join(publicDir, "images", "uploads", "reviews", "test-review-photo.webp");
  fs.mkdirSync(path.dirname(photoFile), { recursive: true });
  fs.writeFileSync(photoFile, "photo");

  const email = `admin-reviews-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const signUp = await auth.api.signUpEmail({
    body: { email, password: "Reviews-Doll-2026", name: "Модератор" },
  });
  userId = signUp.user.id;

  const category = await db.category.create({
    data: { slug: `admin-reviews-cat-${Date.now()}`, name: "Отзывы админки" },
  });
  categoryId = category.id;
  const product = await db.product.create({
    data: {
      slug: `admin-reviews-product-${Date.now()}`,
      name: "Кукла для модерации",
      description: "",
      price: 100,
      image: "",
      status: "published",
      categoryId: category.id,
    },
  });
  productId = product.id;
  const review = await db.review.create({
    data: {
      userId,
      productId,
      rating: 2,
      title: "Есть замечания",
      text: "Текст отзыва с фото",
      photos: JSON.stringify([photoPath]),
    },
  });
  reviewId = review.id;
  await db.reviewReport.create({
    data: { reviewId: review.id, reporterKey: "moderator-test", reason: "spam" },
  });
});

afterAll(async () => {
  if (previousPublicDir === undefined) delete process.env.PUBLIC_DIR;
  else process.env.PUBLIC_DIR = previousPublicDir;
  await db.user.deleteMany({ where: { id: userId } });
  await db.product.deleteMany({ where: { id: productId } });
  await db.category.deleteMany({ where: { id: categoryId } });
  fs.rmSync(publicDir, { recursive: true, force: true });
});

describe("/api/admin/reviews", () => {
  it("без админской cookie → 401", async () => {
    expect((await ADMIN_GET(adminRequest("/api/admin/reviews", "GET", { cookie: false }))).status).toBe(401);
  });

  it("список отдаёт отзыв с товаром, автором и фото", async () => {
    const response = await ADMIN_GET(adminRequest("/api/admin/reviews", "GET"));
    expect(response.status).toBe(200);
    const data = (await response.json()) as {
      items: {
        id: number;
        rating: number;
        author: string;
        photos: string[];
        product: { id: number; name: string };
      }[];
      total: number;
    };
    expect(data.total).toBe(1);
    expect(data.items).toEqual([
      expect.objectContaining({
        id: reviewId,
        rating: 2,
        author: "Модератор",
        photos: [photoPath],
        product: expect.objectContaining({ id: productId, name: "Кукла для модерации" }),
        reportsCount: 1,
      }),
    ]);
  });

  it("фильтры по товару, автору и оценке сужают total", async () => {
    const total = async (query: string): Promise<number> => {
      const response = await ADMIN_GET(adminRequest(`/api/admin/reviews?${query}`, "GET"));
      expect(response.status).toBe(200);
      return ((await response.json()) as { total: number }).total;
    };
    expect(await total(`productIds=${productId}`)).toBe(1);
    expect(await total("productIds=999999")).toBe(0);
    expect(await total(`userIds=${userId}`)).toBe(1);
    expect(await total("userIds=missing-user")).toBe(0);
    expect(await total("rating=2")).toBe(1);
    expect(await total("rating=5")).toBe(0);
  });

  it("фильтр «с жалобами» оставляет только отзывы с жалобой", async () => {
    const cleanProduct = await db.product.create({
      data: {
        slug: `admin-reviews-clean-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: "Товар без жалоб",
        description: "",
        price: 100,
        image: "",
        status: "published",
        categoryId,
      },
    });
    await db.review.create({
      data: {
        userId,
        productId: cleanProduct.id,
        rating: 5,
        text: "Чистый отзыв без жалоб",
      },
    });
    try {
      const get = async (query: string) => {
        const response = await ADMIN_GET(adminRequest(`/api/admin/reviews?${query}`, "GET"));
        expect(response.status).toBe(200);
        return (await response.json()) as {
          items: { reportsCount: number }[];
          total: number;
        };
      };
      expect((await get("")).total).toBe(2);
      const reported = await get("reported=1");
      expect(reported.total).toBe(1);
      expect(reported.items[0].reportsCount).toBe(1);
      expect((await get("reported=0")).total).toBe(2);
    } finally {
      await db.product.delete({ where: { id: cleanProduct.id } });
    }
  });

  it("справочник авторов отдаёт только авторов с отзывами", async () => {
    const response = await AUTHORS_GET(adminRequest("/api/admin/reviews/authors", "GET"));
    expect(response.status).toBe(200);
    const authors = (await response.json()) as { id: string; name: string }[];
    expect(authors).toContainEqual({ id: userId, name: "Модератор" });
  });

  it("пагинация: вторая страница пустая при одной записи", async () => {
    const first = await ADMIN_GET(adminRequest("/api/admin/reviews?page=1&limit=1", "GET"));
    expect(((await first.json()) as { items: unknown[] }).items).toHaveLength(1);
    const second = await ADMIN_GET(adminRequest("/api/admin/reviews?page=2&limit=1", "GET"));
    const data = (await second.json()) as { items: unknown[]; total: number };
    expect(data.items).toHaveLength(0);
    expect(data.total).toBe(1);
  });

  it("некорректные параметры → 400", async () => {
    for (const query of ["rating=9", "rating=abc", "productIds=abc", "reported=2", "page=0", "limit=101"]) {
      expect((await ADMIN_GET(adminRequest(`/api/admin/reviews?${query}`, "GET"))).status).toBe(400);
    }
  });

  it("удаление без Origin → 403, отзыв на месте", async () => {
    const response = await ADMIN_DELETE(
      adminRequest(`/api/admin/reviews/${reviewId}`, "DELETE", { origin: false }),
      { params: Promise.resolve({ id: String(reviewId) }) },
    );
    expect(response.status).toBe(403);
    expect(await db.review.findUnique({ where: { id: reviewId } })).not.toBeNull();
  });

  it("удаление убирает отзыв и его фото", async () => {
    const response = await ADMIN_DELETE(
      adminRequest(`/api/admin/reviews/${reviewId}`, "DELETE"),
      { params: Promise.resolve({ id: String(reviewId) }) },
    );
    expect(response.status).toBe(200);
    expect(await db.review.findUnique({ where: { id: reviewId } })).toBeNull();
    expect(
      fs.existsSync(path.join(publicDir, "images", "uploads", "reviews", "test-review-photo.webp")),
    ).toBe(false);
  });

  it("удаление несуществующего отзыва → 404", async () => {
    const response = await ADMIN_DELETE(
      adminRequest(`/api/admin/reviews/${reviewId}`, "DELETE"),
      { params: Promise.resolve({ id: String(reviewId) }) },
    );
    expect(response.status).toBe(404);
  });
});
