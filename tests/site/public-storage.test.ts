import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { PUT } from "@/app/api/products/[id]/route";
import { callInternalRoute } from "./helpers/call-internal-route";
import { createDraftProduct, ensureImportedCategory } from "./helpers/db-helpers";

/**
 * Публичное хранилище импортированных изображений (S3/MinIO/CDN).
 *
 * В dev importer кладёт файлы в public/images/uploads — сайт принимает
 * локальные пути /images/uploads/<sha256>.webp. В prod файлы лежат в S3, и
 * importer отдаёт абсолютные URL; сайт принимает их, только если задан
 * PUBLIC_STORAGE_URL (см. src/lib/public-storage.ts).
 */

const BASE = "https://cdn.example.com/catalog-images";
const SHA = "a".repeat(64);

const ADMIN_HEADERS: Record<string, string> = {
  origin: "http://localhost:3000",
  host: "localhost:3000",
  cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}`,
};

afterEach(() => {
  delete process.env.PUBLIC_STORAGE_URL;
});

async function draftViaInternalApi(): Promise<number> {
  const response = await callInternalRoute("/api/internal/catalog/drafts", "POST", {
    sourceUrl: `https://amazon.com/dp/B-PUBSTORE-${Math.floor(Math.random() * 1e9)}`,
    sourceSite: "amazon",
    name: "Товар для публичного хранилища",
  });
  return (response.body as Record<string, unknown>).productId as number;
}

describe("внутренний API images — публичное хранилище", () => {
  it("без PUBLIC_STORAGE_URL абсолютный URL отвергается — 400", async () => {
    const productId = await draftViaInternalApi();
    const response = await callInternalRoute(`/api/internal/catalog/products/${productId}/images`, "POST", {
      images: [{ url: `${BASE}/${SHA}.webp`, sha256: SHA, isMain: true, sortOrder: 0 }],
    });
    expect(response.status).toBe(400);
  });

  it("с PUBLIC_STORAGE_URL абсолютный URL принимается и сохраняется", async () => {
    process.env.PUBLIC_STORAGE_URL = BASE;
    const productId = await draftViaInternalApi();
    const url = `${BASE}/${SHA}.webp`;
    const response = await callInternalRoute(`/api/internal/catalog/products/${productId}/images`, "POST", {
      images: [{ url, sha256: SHA, isMain: true, sortOrder: 0 }],
    });
    expect(response.status).toBe(200);

    const row = await db.productImage.findFirst({ where: { productId } });
    expect(row?.url).toBe(url);
    expect(row?.sha256).toBe(SHA);

    const product = await db.product.findUnique({ where: { id: productId }, select: { image: true } });
    expect(product?.image).toBe(url);
  });

  it("URL чужого хоста отвергается — 400", async () => {
    process.env.PUBLIC_STORAGE_URL = BASE;
    const productId = await draftViaInternalApi();
    const response = await callInternalRoute(`/api/internal/catalog/products/${productId}/images`, "POST", {
      images: [{ url: `https://evil.example.com/${SHA}.webp`, sha256: SHA, isMain: true, sortOrder: 0 }],
    });
    expect(response.status).toBe(400);
  });

  it("URL публичного хранилища с чужим sha256 отвергается — 400", async () => {
    process.env.PUBLIC_STORAGE_URL = BASE;
    const productId = await draftViaInternalApi();
    const response = await callInternalRoute(`/api/internal/catalog/products/${productId}/images`, "POST", {
      images: [{ url: `${BASE}/${"b".repeat(64)}.webp`, sha256: SHA, isMain: true, sortOrder: 0 }],
    });
    expect(response.status).toBe(400);
  });
});

describe("PUT /api/products/[id] — фото публичного хранилища", () => {
  it("черновик принимает абсолютный URL хранилища (файла на диске нет)", async () => {
    process.env.PUBLIC_STORAGE_URL = BASE;
    const { id: categoryId } = await ensureImportedCategory();
    const id = await createDraftProduct({ categoryId });
    const url = `${BASE}/${SHA}.webp`;

    const request = new NextRequest(`http://localhost:3000/api/products/${id}`, {
      method: "PUT",
      headers: { ...ADMIN_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ categoryId, name: "Товар из S3", images: [{ url, isMain: true }] }),
    });
    const response = await PUT(request, { params: Promise.resolve({ id: String(id) }) });
    expect(response.status).toBe(200);

    const row = await db.productImage.findFirst({ where: { productId: id } });
    expect(row?.url).toBe(url);
  });

  it("без PUBLIC_STORAGE_URL абсолютный URL отвергается — 400", async () => {
    const { id: categoryId } = await ensureImportedCategory();
    const id = await createDraftProduct({ categoryId });
    const url = `${BASE}/${SHA}.webp`;

    const request = new NextRequest(`http://localhost:3000/api/products/${id}`, {
      method: "PUT",
      headers: { ...ADMIN_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ categoryId, name: "Товар из S3", images: [{ url, isMain: true }] }),
    });
    const response = await PUT(request, { params: Promise.resolve({ id: String(id) }) });
    expect(response.status).toBe(400);
  });
});
