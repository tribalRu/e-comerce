// Создание отдельного черновика-товара из варианта источника.

import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { POST } from "@/app/api/products/[id]/sources/[sourceId]/create-product/route";

const ADMIN_HEADERS: Record<string, string> = {
  origin: "http://localhost:3000",
  host: "localhost:3000",
  cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}`,
};

function photo(label: string) {
  const sha256 = createHash("sha256").update(label).digest("hex");
  return { url: `/images/uploads/${sha256}.webp`, sha256, sourceUrl: `https://img.example/${label}.jpg` };
}

async function seed() {
  const category = await db.category.create({
    data: { slug: `sp-cat-${Math.floor(Math.random() * 1e9)}`, name: "Источники" },
  });
  const product = await db.product.create({
    data: {
      slug: `sp-product-${Math.floor(Math.random() * 1e9)}`,
      name: "Основной товар",
      description: "",
      price: 100,
      image: "",
      categoryId: category.id,
    },
    select: { id: true },
  });
  const row = await db.productSource.create({
    data: {
      productId: product.id,
      source: "youloveit",
      url: "https://www.youloveit.com/dolls/x.html#teela-2",
      status: "ok",
      name: "Teela Live-Action Film doll",
      description: "Описание куклы",
      photos: JSON.stringify([photo("teela-1"), photo("teela-2")]),
      fetchedAt: new Date(),
    },
  });
  return { productId: product.id, rowId: row.id, categoryId: category.id };
}

async function createFrom(productId: number, sourceId: number) {
  const request = new NextRequest(
    `http://localhost:3000/api/products/${productId}/sources/${sourceId}/create-product`,
    { method: "POST", headers: ADMIN_HEADERS },
  );
  const response = await POST(request, {
    params: Promise.resolve({ id: String(productId), sourceId: String(sourceId) }),
  });
  return { status: response.status, body: (await response.json()) as any };
}

afterEach(async () => {
  await db.productImage.deleteMany({});
  await db.productSource.deleteMany({});
  await db.product.deleteMany({});
});

describe("POST create-product из варианта источника", () => {
  it("создаёт черновик с именем, описанием и фото варианта", async () => {
    const { productId, rowId } = await seed();

    const response = await createFrom(productId, rowId);

    expect(response.status).toBe(201);
    const created = await db.product.findUnique({
      where: { id: response.body.productId },
      include: { images: true },
    });
    expect(created).toMatchObject({
      name: "Teela Live-Action Film doll",
      description: "Описание куклы",
      status: "draft",
      price: 0,
      sourceUrl: "https://www.youloveit.com/dolls/x.html#teela-2",
      sourceSite: "youloveit",
    });
    expect(created?.images).toHaveLength(2);
    expect(created?.image).toBe(created?.images[0]?.url);
  });

  it("повторный вызов возвращает уже созданный товар без дубля", async () => {
    const { productId, rowId } = await seed();

    const first = await createFrom(productId, rowId);
    const second = await createFrom(productId, rowId);

    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ productId: first.body.productId, existed: true });
    const count = await db.product.count({
      where: { sourceUrl: "https://www.youloveit.com/dolls/x.html#teela-2" },
    });
    expect(count).toBe(1);
  });

  it("вариант без названия → 400", async () => {
    const { productId } = await seed();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TEST0001",
        status: "pending",
      },
    });

    const response = await createFrom(productId, row.id);

    expect(response.status).toBe(400);
  });
});
