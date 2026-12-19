import { afterAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { PUT } from "@/app/api/products/[id]/route";
import { ensureImportedCategory, createImageFile, cleanupTestFiles } from "./helpers/db-helpers";

const ADMIN_HEADERS: Record<string, string> = {
  origin: "http://localhost:3000",
  host: "localhost:3000",
  cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}`,
};

async function createCategory(name: string): Promise<number> {
  const created = await db.category.create({
    data: { slug: `cat-${Math.floor(Math.random() * 1e9)}-${name.slice(0, 4)}`, name },
  });
  return created.id;
}

async function createDraft(overrides: Record<string, unknown> = {}): Promise<number> {
  const { id: categoryId } = await ensureImportedCategory();
  const created = await db.product.create({
    data: {
      slug: `put-test-${Math.floor(Math.random() * 1e9)}`,
      name: "Черновик для PUT",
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

async function putProduct(
  id: number,
  body: Record<string, unknown>,
): Promise<{ status: number; body: any }> {
  const request = new NextRequest(`http://localhost:3000/api/products/${id}`, {
    method: "PUT",
    headers: { ...ADMIN_HEADERS, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const response = await PUT(request, { params: Promise.resolve({ id: String(id) }) });
  return { status: response.status, body: await response.json() };
}

afterAll(cleanupTestFiles);

describe("PUT /api/products/[id] — черновики (смягчённые правила)", () => {
  it("draft: PUT {name, price: 0, description: \"\", images: []} — 200, правила черновика", async () => {
    const categoryId = (await ensureImportedCategory()).id;
    const id = await createDraft({ categoryId });
    const response = await putProduct(id, {
      categoryId,
      name: "Обновлённое название",
      price: 0,
      description: "",
      images: [],
    });
    expect(response.status).toBe(200);
    const product = await db.product.findUnique({ where: { id }, select: { name: true, price: true, description: true, status: true } });
    expect(product?.name).toBe("Обновлённое название");
    expect(product?.price).toBe(0);
    expect(product?.description).toBe("");
    expect(product?.status).toBe("draft");
  });

  it("draft: PUT {price: -5} — 400 (отрицательная цена)", async () => {
    const categoryId = (await ensureImportedCategory()).id;
    const id = await createDraft({ categoryId });
    const response = await putProduct(id, { price: -5 });
    expect(response.status).toBe(400);
  });

  it("draft: PUT без name — 400 (name обязателен в черновике)", async () => {
    const categoryId = (await ensureImportedCategory()).id;
    const id = await createDraft({ categoryId });
    const response = await putProduct(id, { categoryId, price: 0 });
    expect(response.status).toBe(400);
  });

  it("публикованный: PUT {price: 0} — 400 (цена ≥ 1)", async () => {
    const categoryId = await createCategory("Публикованный");
    const created = await db.product.create({
      data: {
        slug: `put-pub-${Math.floor(Math.random() * 1e9)}`,
        name: "Публикованный товар",
        description: "Описание",
        price: 10,
        image: "",
        stock: 5,
        status: "published",
        categoryId,
      },
      select: { id: true },
    });
    const response = await putProduct(created.id, { price: 0 });
    expect(response.status).toBe(400);
  });

  it("служебные поля не меняются: sourceUrl, status, slug", async () => {
    const categoryId = (await ensureImportedCategory()).id;
    const sourceUrl = "https://amazon.com/dp/B-PUT-SERVICE";
    const id = await createDraft({ sourceUrl, sourceSite: "amazon", status: "draft", categoryId });
    const before = await db.product.findUnique({ where: { id }, select: { slug: true, sourceUrl: true, status: true } });
    const response = await putProduct(id, { categoryId, name: "Новое имя", price: 0 });
    expect(response.status).toBe(200);
    const after = await db.product.findUnique({ where: { id }, select: { slug: true, sourceUrl: true, status: true } });
    expect(after?.slug).toBe(before?.slug);
    expect(after?.sourceUrl).toBe(sourceUrl);
    expect(after?.status).toBe("draft");
  });

  it("галерея: при замене images — sha256 и sourceUrl сохраняются по тем же URL", async () => {
    const categoryId = (await ensureImportedCategory()).id;
    const imageUrl = createImageFile(`put-gallery-${Math.floor(Math.random() * 1e9)}.webp`);
    const id = await createDraft({ categoryId });
    const row = await db.productImage.create({
      data: {
        productId: id,
        url: imageUrl,
        sha256: "a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8",
        sourceUrl: "https://amzn.com/dp/B-GALLERY",
        isMain: true,
        sortOrder: 0,
      },
      select: { sha256: true, sourceUrl: true },
    });
    await db.product.update({ where: { id }, data: { image: imageUrl } });

    const response = await putProduct(id, { categoryId, name: "Галерея", images: [{ url: imageUrl, isMain: true, sortOrder: 0 }] });
    expect(response.status).toBe(200);
    const after = await db.productImage.findMany({ where: { productId: id } });
    expect(after).toHaveLength(1);
    expect(after[0].sha256).toBe(row.sha256);
    expect(after[0].sourceUrl).toBe("https://amzn.com/dp/B-GALLERY");
    const product = await db.product.findUnique({ where: { id }, select: { image: true } });
    expect(product?.image).toBe(imageUrl);
  });

  it("draft: PUT с пустым images — успех (0 фото)", async () => {
    const categoryId = (await ensureImportedCategory()).id;
    const id = await createDraft({ categoryId });
    const response = await putProduct(id, { categoryId, name: "Пустой набор", images: [] });
    expect(response.status).toBe(200);
    const images = await db.productImage.findMany({ where: { productId: id } });
    expect(images).toHaveLength(0);
  });

  it("без админской cookie → 401 (но Origin+Host корректны)", async () => {
    const id = await createDraft();
    const request = new NextRequest(`http://localhost:3000/api/products/${id}`, {
      method: "PUT",
      headers: { origin: "http://localhost:3000", host: "localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ price: 3 }),
    });
    const response = await PUT(request, { params: Promise.resolve({ id: String(id) }) });
    expect(response.status).toBe(401);
  });
});

describe("PUT /api/products/[id] - предоплата", () => {
  it("сохраняет 1000 и отклоняет произвольную сумму", async () => {
    const categoryId = (await ensureImportedCategory()).id;
    const id = await createDraft({ categoryId });
    const base = { categoryId, name: "С предоплатой", price: 0, description: "", images: [] };
    const saved = await putProduct(id, { ...base, prepaymentAmount: 1000 });
    expect(saved.status).toBe(200);
    expect((await db.product.findUnique({ where: { id } }))?.prepaymentAmount).toBe(1000);

    const invalid = await putProduct(id, { ...base, prepaymentAmount: 1234 });
    expect(invalid.status).toBe(400);
  });
});
