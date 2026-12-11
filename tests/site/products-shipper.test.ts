// Оригиналы для учёта и признак шиппера в API товара (админка).

import { afterAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { PUT } from "@/app/api/products/[id]/route";
import { POST as createProduct } from "@/app/api/products/route";
import { ensureImportedCategory, createImageFile, cleanupTestFiles } from "./helpers/db-helpers";

const ADMIN_HEADERS: Record<string, string> = {
  origin: "http://localhost:3000",
  host: "localhost:3000",
  cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}`,
};

async function createDraft(): Promise<{ id: number; categoryId: number }> {
  const { id: categoryId } = await ensureImportedCategory();
  const created = await db.product.create({
    data: {
      slug: `shipper-test-${Math.floor(Math.random() * 1e9)}`,
      name: "Черновик шиппера",
      description: "",
      price: 0,
      image: "",
      stock: 0,
      status: "draft",
      categoryId,
    },
    select: { id: true },
  });
  return { id: created.id, categoryId };
}

async function putProduct(id: number, body: Record<string, unknown>) {
  const request = new NextRequest(`http://localhost:3000/api/products/${id}`, {
    method: "PUT",
    headers: { ...ADMIN_HEADERS, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const response = await PUT(request, { params: Promise.resolve({ id: String(id) }) });
  return { status: response.status, body: await response.json() };
}

afterAll(cleanupTestFiles);

describe("PUT /api/products/[id] — оригиналы и шиппер", () => {
  it("сохраняет lineOriginal, characterOriginal и shipperAvailable", async () => {
    const { id, categoryId } = await createDraft();
    const response = await putProduct(id, {
      name: "Черновик шиппера",
      categoryId,
      lineOriginal: "Signature",
      characterOriginal: "Barbie",
      shipperAvailable: true,
      sourceName: "Barbie Signature Doll",
      brandOriginal: "Barbie",
    });
    if (response.status !== 200) console.log("PUT error body:", JSON.stringify(response.body));
    expect(response.status).toBe(200);

    const product = await db.product.findUnique({
      where: { id },
      select: {
        lineOriginal: true,
        characterOriginal: true,
        shipperAvailable: true,
        sourceName: true,
        brandOriginal: true,
      },
    });
    expect(product).toEqual({
      lineOriginal: "Signature",
      characterOriginal: "Barbie",
      shipperAvailable: true,
      sourceName: "Barbie Signature Doll",
      brandOriginal: "Barbie",
    });
  });

  it("POST сохраняет оригиналы и шиппер при создании товара", async () => {
    const { categoryId } = await createDraft();
    const image = createImageFile("shipper-post.png");
    const request = new NextRequest("http://localhost:3000/api/products", {
      method: "POST",
      headers: { ...ADMIN_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({
        name: "Создаваемый товар",
        categoryId,
        description: "Описание товара",
        price: 1000,
        images: [{ url: image, isMain: true }],
        sourceName: "Created Product EN",
        brandOriginal: "Barbie",
        lineOriginal: "Signature",
        characterOriginal: "Barbie",
        shipperAvailable: true,
      }),
    });
    const response = await createProduct(request);
    if (response.status !== 201) console.log("POST error body:", await response.clone().text());
    expect(response.status).toBe(201);
    const body = (await response.json()) as { id: number };

    const product = await db.product.findUnique({
      where: { id: body.id },
      select: {
        sourceName: true,
        brandOriginal: true,
        lineOriginal: true,
        characterOriginal: true,
        shipperAvailable: true,
      },
    });
    expect(product).toEqual({
      sourceName: "Created Product EN",
      brandOriginal: "Barbie",
      lineOriginal: "Signature",
      characterOriginal: "Barbie",
      shipperAvailable: true,
    });
  });

  it("пустая строка оригинала → null (очистка поля)", async () => {
    const { id, categoryId } = await createDraft();
    const response = await putProduct(id, { name: "Черновик шиппера", categoryId, lineOriginal: "  " });
    expect(response.status).toBe(200);

    const product = await db.product.findUnique({
      where: { id },
      select: { lineOriginal: true },
    });
    expect(product?.lineOriginal).toBeNull();
  });

  it("PUT только sourceName пересобирает searchTerms", async () => {
    const { id, categoryId } = await createDraft();
    const response = await putProduct(id, {
      name: "Черновик шиппера",
      categoryId,
      sourceName: "Barbie Signature Doll",
    });
    expect(response.status).toBe(200);

    const product = await db.product.findUnique({
      where: { id },
      select: { searchTerms: true },
    });
    expect(product?.searchTerms.toLowerCase()).toContain("barbie");
  });

  it("images[].isHover сохраняется в ProductImage и Product.hoverImage", async () => {
    const { id, categoryId } = await createDraft();
    const main = createImageFile("hover-main.png");
    const hover = createImageFile("hover-extra.png");
    const response = await putProduct(id, {
      name: "Черновик шиппера",
      categoryId,
      images: [
        { url: main, isMain: true },
        { url: hover, isHover: true },
      ],
    });
    expect(response.status).toBe(200);

    const product = await db.product.findUnique({
      where: { id },
      select: { hoverImage: true },
    });
    expect(product?.hoverImage).toBe(hover);

    const rows = await db.productImage.findMany({
      where: { productId: id },
      orderBy: { sortOrder: "asc" },
      select: { isHover: true },
    });
    expect(rows.map((row) => row.isHover)).toEqual([false, true]);
  });

  it("SKU производителя сохраняется в кодах", async () => {
    const { id, categoryId } = await createDraft();
    const response = await putProduct(id, {
      name: "Черновик шиппера",
      categoryId,
      sourceCodes: { sku: "DL023A" },
    });
    expect(response.status).toBe(200);

    const product = await db.product.findUnique({
      where: { id },
      select: { sourceCodes: true },
    });
    expect(JSON.parse(product?.sourceCodes ?? "{}")).toMatchObject({ sku: "DL023A" });
  });

  it("orderable сохраняется и валидируется", async () => {
    const { id, categoryId } = await createDraft();
    const ok = await putProduct(id, { name: "Черновик шиппера", categoryId, orderable: true });
    expect(ok.status).toBe(200);
    const saved = await db.product.findUnique({ where: { id }, select: { orderable: true } });
    expect(saved?.orderable).toBe(true);

    const bad = await putProduct(id, { name: "Черновик шиппера", orderable: "yes" });
    expect(bad.status).toBe(400);
  });

  it("shipperAvailable не boolean → 400", async () => {
    const { id } = await createDraft();
    const response = await putProduct(id, { name: "Черновик шиппера", shipperAvailable: "yes" });
    expect(response.status).toBe(400);
  });

  it("lineOriginal длиннее 80 символов → 400", async () => {
    const { id } = await createDraft();
    const response = await putProduct(id, { name: "Черновик шиппера", lineOriginal: "x".repeat(81) });
    expect(response.status).toBe(400);
  });
});
