import { afterAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { POST } from "@/app/api/products/[id]/publish/route";
import { ensureImportedCategory, createImageFile, cleanupTestFiles } from "./helpers/db-helpers";

const ADMIN_HEADERS: Record<string, string> = {
  origin: "http://localhost:3000",
  host: "localhost:3000",
  cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}`,
};

function productUrl(id: number): string {
  return `http://localhost:3000/api/products/${id}/publish`;
}

async function createCategory(name: string): Promise<{ id: number }> {
  const created = await db.category.create({
    data: { slug: `cat-${Math.floor(Math.random() * 1e9)}-${name.slice(0, 4)}`, name },
  });
  return { id: created.id };
}

/** Черновик с заданными полями — сердцевина публикации. */
async function createDraft(overrides: Record<string, unknown>): Promise<number> {
  const { id: categoryId } = await ensureImportedCategory();
  const created = await db.product.create({
    data: {
      slug: `publish-test-${Math.floor(Math.random() * 1e9)}`,
      name: "Товар для публикации",
      description: "",
      price: 0,
      image: "",
      stock: 0,
      status: "draft",
      categoryId,
      ...overrides,
    },
    select: { id: true },
  });
  return created.id;
}

async function publish(id: number): Promise<{ status: number; body: any }> {
  const request = new NextRequest(productUrl(id), { method: "POST", headers: ADMIN_HEADERS });
  const response = await POST(request, { params: Promise.resolve({ id: String(id) }) });
  return { status: response.status, body: await response.json() };
}

function checkFields(body: any): string[] {
  return (body?.error?.checks as Array<{ field: string }> | undefined)?.map((check) => check.field) ?? [];
}

afterAll(cleanupTestFiles);

describe("publish — нарушения (в отдельности и все сразу)", () => {
  it("price 0 → 422, checks содержит price", async () => {
    const id = await createDraft({});
    const response = await publish(id);
    expect(response.status).toBe(422);
    expect(checkFields(response.body)).toContain("price");
  });

  it("нет фото (нет галереи, пустое product.image) → 422, checks содержит image и images", async () => {
    const id = await createDraft({ price: 100 });
    const response = await publish(id);
    expect(response.status).toBe(422);
    const fields = checkFields(response.body);
    expect(fields).toContain("image");
    expect(fields).toContain("images");
  });

  it("нет файла главного фото (файла на диске нет) → 422, checks содержит images", async () => {
    const id = await createDraft({ price: 100, image: "/images/uploads/ghost-photo.webp" });
    await db.productImage.create({
      data: {
        productId: id,
        url: "/images/uploads/ghost-photo.webp",
        sha256: "f".repeat(64),
        isMain: true,
        sortOrder: 0,
      },
    });
    const response = await publish(id);
    expect(response.status).toBe(422);
    const messages = (response.body?.error?.checks as Array<{ message: string }>).map((check) => check.message);
    expect(messages.some((message) => message.includes("Файл изображения не найден"))).toBe(true);
  });

  it("пустое описание → 422, checks содержит description", async () => {
    const id = await createDraft({ price: 100, description: "  " });
    const response = await publish(id);
    expect(response.status).toBe(422);
    expect(checkFields(response.body)).toContain("description");
  });

  it("категория «Импорт» → 422, checks содержит categoryId", async () => {
    const id = await createDraft({ price: 100, description: "Текст" });
    await db.productImage.create({ data: { productId: id, url: "/images/uploads/any.webp", isMain: true, sortOrder: 0 } });
    const response = await publish(id);
    expect(response.status).toBe(422);
    expect(checkFields(response.body)).toContain("categoryId");
  });

  it("все нарушения сразу → 5 checks (price, image/images, description, categoryId)", async () => {
    const id = await createDraft({ price: 0 });
    const response = await publish(id);
    expect(response.status).toBe(422);
    const fields = checkFields(response.body);
    expect(fields).toEqual(expect.arrayContaining(["price", "image", "images", "description", "categoryId"]));
    expect(fields).toHaveLength(5);
  });

  it("без админской cookie → 401 (но Origin+Host корректны)", async () => {
    const id = await createDraft({ price: 100, description: "Текст" });
    const request = new NextRequest(productUrl(id), {
      method: "POST",
      headers: { origin: "http://localhost:3000", host: "localhost:3000" },
    });
    const response = await POST(request, { params: Promise.resolve({ id: String(id) }) });
    expect(response.status).toBe(401);
  });
});

describe("publish — успех и повтор", () => {
  it("полный черновик: опубликован; повтор → alreadyPublished", async () => {
    const imageUrl = createImageFile(`publish-ok-${Math.floor(Math.random() * 1e9)}.webp`);
    const { id: categoryId } = await createCategory("Опубликованный черновик");
    const id = await createDraft({ price: 5, description: "Описание готового товара", image: imageUrl, categoryId });
    await db.productImage.create({ data: { productId: id, url: imageUrl, isMain: true, sortOrder: 0 } });

    const first = await publish(id);
    expect(first.status).toBe(200);
    expect(first.body.alreadyPublished).toBe(false);
    expect(first.body.product.status).toBe("published");

    const second = await publish(id);
    expect(second.status).toBe(200);
    expect(second.body.alreadyPublished).toBe(true);
    expect(second.body.product.status).toBe("published");
  });

  it("stock 0 — warning, статус published", async () => {
    const imageUrl = createImageFile(`publish-stock-${Math.floor(Math.random() * 1e9)}.webp`);
    const { id: categoryId } = await createCategory("Без остатка");
    const id = await createDraft({ price: 5, description: "Текст", image: imageUrl, stock: 0, categoryId });
    await db.productImage.create({ data: { productId: id, url: imageUrl, isMain: true, sortOrder: 0 } });
    const response = await publish(id);
    expect(response.status).toBe(200);
    expect(response.body.alreadyPublished).toBe(false);
    expect(response.body.warnings).toHaveLength(1);
    expect(response.body.warnings[0].field).toBe("stock");
    const product = await db.product.findUnique({ where: { id }, select: { status: true } });
    expect(product?.status).toBe("published");
  });

  it("два параллельных вызова — ровно один успешный (conditional updateMany)", async () => {
    const imageUrl = createImageFile(`publish-par-${Math.floor(Math.random() * 1e9)}.webp`);
    const { id: categoryId } = await createCategory("Параллельный");
    const id = await createDraft({ price: 7, description: "Текст параллельного товара", image: imageUrl, categoryId });
    await db.productImage.create({ data: { productId: id, url: imageUrl, isMain: true, sortOrder: 0 } });
    const [a, b] = await Promise.all([publish(id), publish(id)]);
    const successes = [a, b].filter((response) => response.body?.alreadyPublished === false);
    expect(successes).toHaveLength(1);
    const product = await db.product.findUnique({ where: { id }, select: { status: true } });
    expect(product?.status).toBe("published");
  });
});

describe("publish — дополнительно (Этап 8b)", () => {
  it("publish: уже опубликован — alreadyPublished: true, warnings []", async () => {
    const categoryId = (await ensureImportedCategory()).id;
    const product = await db.product.create({
      data: {
        slug: `pub-already-${Math.floor(Math.random() * 1e9)}`,
        name: "Уже опубликованный товар",
        description: "",
        price: 5,
        image: "",
        stock: 1,
        status: "published",
        categoryId,
      },
      select: { id: true },
    });
    const response = await POST(
      new NextRequest(productUrl(product.id), { method: "POST", headers: { ...ADMIN_HEADERS } }),
      { params: Promise.resolve({ id: String(product.id) }) },
    );
    expect(response.status).toBe(200);
    const body: any = await response.json();
    expect(body.alreadyPublished).toBe(true);
    expect(body.warnings).toEqual([]);
  });

  it("publish: несуществующий товар — 404", async () => {
    const response = await POST(
      new NextRequest("http://localhost:3000/api/products/999999/publish", { method: "POST", headers: { ...ADMIN_HEADERS } }),
      { params: Promise.resolve({ id: "999999" }) },
    );
    expect(response.status).toBe(404);
  });
});
