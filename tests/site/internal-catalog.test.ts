import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { callInternalRoute } from "./helpers/call-internal-route";
import { db } from "@/lib/db";
import fixtures from "../contract/internal-catalog.json";

const DRAFTS_PATH = "/api/internal/catalog/drafts";
const LOOKUP_PATH = "/api/internal/catalog/lookup";

describe("drafts — POST /api/internal/catalog/drafts", () => {
  it("создаёт черновик (201): draft, price 0, категория «Импорт», slug с хешем URL, сохраняет originalPrice/Currency", async () => {
    const response = await callInternalRoute(DRAFTS_PATH, "POST", fixtures.drafts.createRequest);
    expect(response.status).toBe(fixtures.drafts.status);

    const product = await db.product.findUnique({
      where: { id: (response.body as { productId: number }).productId },
      select: {
        id: true,
        slug: true,
        name: true,
        status: true,
        price: true,
        description: true,
        originalPrice: true,
        originalCurrency: true,
        categoryId: true,
        sourceUrl: true,
        sourceSite: true,
      },
    });

    expect(product).not.toBeNull();
    expect(product?.status).toBe("draft");
    expect(product?.price).toBe(0);
    expect(product?.name).toBe(fixtures.drafts.createRequest.name);
    expect(product?.description).toBe(fixtures.drafts.createRequest.description);
    expect(product?.originalPrice).toBe(fixtures.drafts.createRequest.originalPrice);
    expect(product?.originalCurrency).toBe(fixtures.drafts.createRequest.originalCurrency);
    expect(product?.sourceUrl).toBe(fixtures.drafts.createRequest.sourceUrl);
    expect(product?.sourceSite).toBe(fixtures.drafts.createRequest.sourceSite);

    const category = await db.category.findUnique({ where: { id: product!.categoryId } });
    expect(category?.slug).toBe("imported");

    const urlHash = createHash("sha256").update(fixtures.drafts.createRequest.sourceUrl).digest("hex").slice(0, 8);
    expect(product?.slug.endsWith(`-${urlHash}`)).toBe(true);
  });

  it("идемпотентный повтор: 200 existed, тот же productId, дублей нет", async () => {
    const sourceUrl = "https://amazon.com/dp/B-IDEM-100";
    const first = await callInternalRoute(DRAFTS_PATH, "POST", { ...fixtures.drafts.createRequest, sourceUrl });
    expect(first.status).toBe(201);
    const second = await callInternalRoute(DRAFTS_PATH, "POST", { ...fixtures.drafts.createRequest, sourceUrl });
    expect(second.status).toBe(200);
    const secondBody = second.body as { existed: boolean; productId: number };
    const firstBody = first.body as { productId: number };
    expect(secondBody.existed).toBe(true);
    expect(secondBody.productId).toBe(firstBody.productId);
    expect(await db.product.count({ where: { sourceUrl } })).toBe(1);
  });

  it("гонка: параллельные POST с одинаковым sourceUrl — один productId, ровно один товар", async () => {
    const sourceUrl = "https://amazon.com/dp/B-RACE-100";
    const request = { ...fixtures.drafts.createRequest, sourceUrl, name: "Гоночный товар" };
    const [a, b] = await Promise.all([
      callInternalRoute(DRAFTS_PATH, "POST", request),
      callInternalRoute(DRAFTS_PATH, "POST", request),
    ]);
    const aId = (a.body as { productId: number }).productId;
    const bId = (b.body as { productId: number }).productId;
    const ids = new Set([aId, bId]);
    expect(ids.size).toBe(1);
    expect(await db.product.count({ where: { sourceUrl } })).toBe(1);
  });

  it("без подписи — 401", async () => {
    const response = await callInternalRoute(DRAFTS_PATH, "POST", { sourceUrl: "https://x.example/p", name: "X" }, { signed: false });
    expect(response.status).toBe(401);
  });
});

describe("lookup — POST /api/internal/catalog/lookup", () => {
  it("по 1 URL: found по sourceUrl", async () => {
    const draft = await callInternalRoute(DRAFTS_PATH, "POST", {
      sourceUrl: "https://walmart.com/ip/7777",
      sourceSite: "walmart",
      name: "Товар для lookup",
    });
    const productId = (draft.body as { productId: number }).productId;
    const response = await callInternalRoute(LOOKUP_PATH, "POST", { urls: ["https://walmart.com/ip/7777"] });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ found: { "https://walmart.com/ip/7777": productId } });
  });

  it("по 50 URL — 200 (опциональные совпадения не обязательны)", async () => {
    const urls = Array.from({ length: 50 }, (_, index) => `https://amazon.com/dp/B-${index}`);
    const response = await callInternalRoute(LOOKUP_PATH, "POST", { urls });
    expect(response.status).toBe(200);
    expect((response.body as { found: object }).found).toEqual({});
  });

  it("51 URL — 400", async () => {
    const urls = Array.from({ length: 51 }, (_, index) => `https://amazon.com/dp/B-51-${index}`);
    const response = await callInternalRoute(LOOKUP_PATH, "POST", { urls });
    expect(response.status).toBe(400);
  });

  it("пустой массив — 400", async () => {
    const response = await callInternalRoute(LOOKUP_PATH, "POST", { urls: [] });
    expect(response.status).toBe(400);
  });
});

describe("products/[id]/images — POST (внутренний API каталога)", () => {
  async function draftProductId(): Promise<number> {
    const response = await callInternalRoute(DRAFTS_PATH, "POST", {
      sourceUrl: `https://amazon.com/dp/B-IMG-${Math.floor(Math.random() * 1e9)}`,
      sourceSite: "amazon",
      name: "Товар с картинками",
    });
    return (response.body as { productId: number }).productId;
  }

  it("дедуп по sha256 и url: повтор — created 0; главная не меняется", async () => {
    const productId = await draftProductId();
    const path = `/api/internal/catalog/products/${productId}/images`;
    const request = {
      images: [
        {
          url: "/images/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webp",
          sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          sourceUrl: "https://amazon.com/dp/B-X",
          sortOrder: 0,
          isMain: true,
        },
      ],
    };
    const first = await callInternalRoute(path, "POST", request);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ created: 1, ignored: 0 });

    const mainBefore = await db.product.findUnique({ where: { id: productId }, select: { image: true } });
    expect(mainBefore?.image).toBe(request.images[0].url);

    const second = await callInternalRoute(path, "POST", request);
    expect(second.body).toMatchObject({ created: 0 });
    const mainAfter = await db.product.findUnique({ where: { id: productId }, select: { image: true } });
    expect(mainAfter?.image).toBe(mainBefore?.image);
    expect(await db.productImage.count({ where: { productId } })).toBe(1);
  });

  it("новое изображение не становится главным, если уже есть главная", async () => {
    const productId = await draftProductId();
    const path = `/api/internal/catalog/products/${productId}/images`;
    await callInternalRoute(path, "POST", {
      images: [{ url: "/images/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.webp", sha256: "b".repeat(64), isMain: true, sortOrder: 0 }],
    });
    const rows = await db.productImage.findMany({ where: { productId } });
    expect(rows.find((row) => row.isMain)).toBeDefined();

    const response = await callInternalRoute(path, "POST", {
      images: [{ url: "/images/uploads/cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc.webp", sha256: "c".repeat(64), isMain: false, sortOrder: 1 }],
    });
    expect(response.body).toMatchObject({ created: 1 });
    const main = await db.product.findUnique({ where: { id: productId }, select: { image: true } });
    expect(main?.image).toBe("/images/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.webp");
    const all = await db.productImage.findMany({ where: { productId } });
    expect(all.filter((row) => row.isMain)).toHaveLength(1);
  });

  it("404 для несуществующего товара", async () => {
    const response = await callInternalRoute("/api/internal/catalog/products/999999/images", "POST", {
      images: [{ url: `/images/uploads/${"d".repeat(64)}.webp`, sha256: "d".repeat(64), isMain: false, sortOrder: 0 }],
    });
    expect(response.status).toBe(404);
  });

  it("URL изображения должен быть /images/uploads/<sha256>.webp — 400 иначе", async () => {
    const productId = await draftProductId();
    const response = await callInternalRoute(`/api/internal/catalog/products/${productId}/images`, "POST", {
      images: [{ url: "/images/uploads/not-a-hash.webp", sha256: "e".repeat(64), isMain: false, sortOrder: 0 }],
    });
    expect(response.status).toBe(400);
  });

  it("общий лимит 12 на товар: при 14 картинках — created = 12, ignored = 2", async () => {
    const productId = await draftProductId();
    const path = `/api/internal/catalog/products/${productId}/images`;
    const images = Array.from({ length: 14 }, (_, index) => {
      const hash = createHash("sha256").update(`limit-${index}`).digest("hex");
      return { url: `/images/uploads/${hash}.webp`, sha256: hash, isMain: false, sortOrder: index };
    });
    const response = await callInternalRoute(path, "POST", { images });
    expect(response.body).toMatchObject({ created: 12, ignored: 2, maxImages: 12 });
    expect(await db.productImage.count({ where: { productId } })).toBe(12);
  });
});

describe("products/[id]/scrape-data — PATCH (внутренний API каталога)", () => {
  async function draftProduct(): Promise<number> {
    const response = await callInternalRoute(DRAFTS_PATH, "POST", {
      sourceUrl: `https://amazon.com/dp/B-SCRAPE-${Math.floor(Math.random() * 1e9)}`,
      sourceSite: "amazon",
      name: "Товар для scrape-data",
    });
    return (response.body as { productId: number }).productId;
  }

  it("strict: отвергает price, status, slug, categoryId — 400", async () => {
    const productId = await draftProduct();
    for (const body of [{ price: 10 }, { status: "published" }, { slug: "some-slug" }, { categoryId: 1 }]) {
      const response = await callInternalRoute(`/api/internal/catalog/products/${productId}/scrape-data`, "PATCH", body);
      expect(response.status).toBe(400);
    }
  });

  it("valid: обновляет originalPrice/originalCurrency/name/description/lastScrapedAt — 200", async () => {
    const productId = await draftProduct();
    const response = await callInternalRoute(`/api/internal/catalog/products/${productId}/scrape-data`, "PATCH", {
      originalPrice: 1750.25,
      originalCurrency: "usd",
      name: "Обновлённое название",
      description: "Новое описание",
      lastScrapedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ productId });
    const product = await db.product.findUnique({ where: { id: productId }, select: { originalPrice: true, originalCurrency: true, name: true, description: true, lastScrapedAt: true } });
    expect(product?.originalPrice).toBe(1750.25);
    expect(product?.originalCurrency).toBe("USD");
    expect(product?.name).toBe("Обновлённое название");
    expect(product?.description).toBe("Новое описание");
  });

  it("descriptionIfEmpty заполняет только пустое описание", async () => {
    const productId = await draftProduct();
    const first = await callInternalRoute(`/api/internal/catalog/products/${productId}/scrape-data`, "PATCH", {
      descriptionIfEmpty: "Описание из descriptionIfEmpty",
    });
    expect(first.status).toBe(200);
    const afterFirst = await db.product.findUnique({ where: { id: productId }, select: { description: true } });
    expect(afterFirst?.description).toBe("Описание из descriptionIfEmpty");

    const second = await callInternalRoute(`/api/internal/catalog/products/${productId}/scrape-data`, "PATCH", {
      descriptionIfEmpty: "Игнорируется — уже есть",
    });
    expect(second.status).toBe(200);
    const afterSecond = await db.product.findUnique({ where: { id: productId }, select: { description: true } });
    expect(afterSecond?.description).toBe("Описание из descriptionIfEmpty");
  });

  it("404 для несуществующего товара", async () => {
    const response = await callInternalRoute("/api/internal/catalog/products/999999/scrape-data", "PATCH", { originalPrice: 1 });
    expect(response.status).toBe(404);
  });
});

describe("контрактная согласованность внутреннего API (tests/contract/internal-catalog.json)", () => {
  it("принятые фикстурами запросы проходят внутренний API и ответы совпадают с ожидаемыми", async () => {
    const sourceUrl = "https://amazon.com/dp/B-CONTRACT-100";
    const drafts = await callInternalRoute(DRAFTS_PATH, "POST", { ...fixtures.drafts.createRequest, sourceUrl });
    expect(drafts.status).toBe(fixtures.drafts.status);
    expect(drafts.body).toMatchObject({ existed: false });
    expect(typeof (drafts.body as { productId: number }).productId).toBe("number");
    const productId = (drafts.body as { productId: number }).productId;

    const lookup = await callInternalRoute(LOOKUP_PATH, "POST", fixtures.lookup.request);
    expect(lookup.status).toBe(200);
    expect(lookup.body).toMatchObject(fixtures.lookup.response);

    const images = await callInternalRoute(`/api/internal/catalog/products/${productId}/images`, "POST", fixtures.images.registerRequest);
    expect(images.status).toBe(200);
    expect(images.body).toMatchObject(fixtures.images.registerResponse);

    const scrape = await callInternalRoute(`/api/internal/catalog/products/${productId}/scrape-data`, "PATCH", fixtures.scrapeData.validRequest);
    expect(scrape.status).toBe(200);
  });
});

describe("draft — категория «Импорт» (B3)", () => {
  it("draft — категория «Импорт» (slug и name)", async () => {
    const first = await callInternalRoute(DRAFTS_PATH, "POST", { ...fixtures.drafts.createRequest, sourceUrl: "https://amazon.com/dp/B-CAT-100" });
    expect(first.status).toBe(201);
    const productId = (first.body as { productId: number }).productId;
    const product = await db.product.findUnique({ where: { id: productId }, select: { category: { select: { slug: true, name: true } } } });
    expect(product?.category?.slug).toBe("imported");
    expect(product?.category?.name).toBe("Импорт");
  });
});

describe("scrape-data — strict и descriptionIfEmpty (Б8, Б10–Б11)", () => {
  async function createRow(overrides: Record<string, unknown>): Promise<number> {
    const category = await db.category.findFirst({ where: { slug: "imported" } });
    const categoryId = category?.id ?? (await db.category.create({ data: { slug: "imported", name: "Импорт", sort: 999 } })).id;
    const created = await db.product.create({
      data: {
        slug: `sd-${Math.floor(Math.random() * 1e9)}`,
        name: "Товар scrape-data",
        description: "",
        price: 5,
        image: "",
        stock: 3,
        status: "draft",
        categoryId,
        ...overrides,
      },
      select: { id: true },
    });
    return created.id;
  }

  it("scrape-data — strict — price запрещён (400)", async () => {
    const id = await createRow({});
    const response = await callInternalRoute(`/api/internal/catalog/products/${id}/scrape-data`, "PATCH", { price: 10 });
    expect(response.status).toBe(400);
  });

  it("scrape-data — descriptionIfEmpty — заполняет только пустое описание", async () => {
    const id = await createRow({});
    const ok = await callInternalRoute(`/api/internal/catalog/products/${id}/scrape-data`, "PATCH", { descriptionIfEmpty: "Описание через descriptionIfEmpty" });
    expect(ok.status).toBe(200);
    const row = await db.product.findUnique({ where: { id }, select: { description: true } });
    expect(row?.description).toBe("Описание через descriptionIfEmpty");
    const second = await callInternalRoute(`/api/internal/catalog/products/${id}/scrape-data`, "PATCH", { descriptionIfEmpty: "Другое описание" });
    expect(second.status).toBe(200);
    const after = await db.product.findUnique({ where: { id }, select: { description: true } });
    expect(after?.description).toBe("Описание через descriptionIfEmpty");
  });

  it("scrape-data — главная картинка (Product.image) не меняется", async () => {
    const id = await createRow({ image: "/images/uploads/main.png" });
    const response = await callInternalRoute(`/api/internal/catalog/products/${id}/scrape-data`, "PATCH", { originalPrice: 100 });
    expect(response.status).toBe(200);
    const row = await db.product.findUnique({ where: { id }, select: { image: true } });
    expect(row?.image).toBe("/images/uploads/main.png");
  });
});
