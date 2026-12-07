import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { callInternalRoute } from "./helpers/call-internal-route";
import { signInternal } from "./helpers/sign-internal";
import { db } from "@/lib/db";
import fixtures from "../contract/internal-catalog.json";

const DRAFTS_PATH = "/api/internal/catalog/drafts";
const LOOKUP_PATH = "/api/internal/catalog/lookup";
const SPEC_OPTIONS_PATH = "/api/internal/catalog/spec-options";

type Shape = Record<string, unknown>;

/** Имена полей формы — ключи фикстуры (через Object.keys, не строковые литералы). */
function fieldsOf(form: Shape): string[] {
  return Object.keys(form);
}

/**
 * Сверка формы ответа: множество ключей и их типы должны совпадать с формой
 * из фикстура tests/contract/internal-catalog.json. Имена полей читаются из фикстуры.
 */
function expectKeys(label: string, body: unknown, expected: Shape): void {
  const record = body as Record<string, unknown>;
  expect(typeof body, `${label}: тип ответа`).toBe("object");
  const actualKeys = Object.keys(record).sort();
  expect(actualKeys, `${label}: ключи ответа`).toEqual(Object.keys(expected).sort());
  for (const key of actualKeys) {
    const expectedType = expected[key];
    if (typeof expectedType === "string") {
      expect(typeof record[key], `${label}: поле «${key}»`).toBe(expectedType);
    } else {
      expectKeys(`${label}.${key}`, record[key], expectedType as Shape);
    }
  }
}

describe("drafts — POST /api/internal/catalog/drafts", () => {
  it("создаёт черновик: статус из drafts.create.createStatus, форма drafts.create.response, originalPrice/Currency сохраняются", async () => {
    const sourceUrl = `${fixtures.drafts.create.request.sourceUrl}-T1`;
    const request = { ...fixtures.drafts.create.request, sourceUrl };
    const response = await callInternalRoute(DRAFTS_PATH, "POST", request);
    expect(response.status).toBe(fixtures.drafts.create.createStatus);
    expectKeys("drafts.create", response.body, fixtures.forms.draftCreateResponse);

    const body = response.body as Record<string, unknown>;
    const [productIdName, existedName] = fieldsOf(fixtures.forms.draftCreateResponse);
    const productId = body[productIdName] as number;
    expect(body[existedName]).toBe(fixtures.drafts.create.response.existed);

    const product = await db.product.findUnique({
      where: { id: productId },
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
    expect(product?.name).toBe(request.name);
    expect(product?.description).toBe(request.description);
    expect(product?.originalPrice).toBe(request.originalPrice);
    expect(product?.originalCurrency).toBe(request.originalCurrency);
    expect(product?.sourceUrl).toBe(request.sourceUrl);
    expect(product?.sourceSite).toBe(request.sourceSite);

    const category = await db.category.findUnique({ where: { id: product!.categoryId } });
    expect(category?.slug).toBe("imported");

    const urlHash = createHash("sha256").update(sourceUrl).digest("hex").slice(0, 8);
    expect(product?.slug.endsWith(`-${urlHash}`)).toBe(true);
  });

  it("оригиналы учёта: сохраняются при создании и не перезаписываются повтором", async () => {
    const sourceUrl = `${fixtures.drafts.create.request.sourceUrl}-ORIG`;
    const first = await callInternalRoute(DRAFTS_PATH, "POST", {
      ...fixtures.drafts.create.request,
      sourceUrl,
      lineOriginal: "Signature",
      characterOriginal: "Barbie",
    });
    expect(first.status).toBe(fixtures.drafts.create.createStatus);
    const productId = (first.body as Record<string, unknown>)[
      fieldsOf(fixtures.forms.draftCreateResponse)[0]
    ] as number;

    const created = await db.product.findUnique({
      where: { id: productId },
      select: { lineOriginal: true, characterOriginal: true },
    });
    expect(created).toEqual({ lineOriginal: "Signature", characterOriginal: "Barbie" });

    // Повторный POST того же URL возвращает существующий товар без перезаписи
    await callInternalRoute(DRAFTS_PATH, "POST", {
      ...fixtures.drafts.create.request,
      sourceUrl,
      lineOriginal: "Other",
      characterOriginal: "Other",
    });
    const after = await db.product.findUnique({
      where: { id: productId },
      select: { lineOriginal: true, characterOriginal: true },
    });
    expect(after).toEqual({ lineOriginal: "Signature", characterOriginal: "Barbie" });

    // Refresh (strict-схема scrape-data) оригиналы не принимает → 400
    const patch = await callInternalRoute(
      `/api/internal/catalog/products/${productId}/scrape-data`,
      "PATCH",
      { lineOriginal: "X" },
    );
    expect(patch.status).toBe(400);
  });

  it("идемпотентный повтор: статус из drafts.repeat.repeatStatus, existed из drafts.repeat.response", async () => {
    const sourceUrl = `${fixtures.drafts.create.request.sourceUrl}-IDEM`;
    const first = await callInternalRoute(DRAFTS_PATH, "POST", { ...fixtures.drafts.create.request, sourceUrl });
    expect(first.status).toBe(fixtures.drafts.create.createStatus);
    const second = await callInternalRoute(DRAFTS_PATH, "POST", { ...fixtures.drafts.create.request, sourceUrl });
    expect(second.status).toBe(fixtures.drafts.repeat.repeatStatus);
    const secondBody = second.body as Record<string, unknown>;
    const firstBody = first.body as Record<string, unknown>;
    const [productIdName, existedName] = fieldsOf(fixtures.forms.draftCreateResponse);
    expect(secondBody[existedName]).toBe(fixtures.drafts.repeat.response.existed);
    expect(secondBody[productIdName]).toBe(firstBody[productIdName]);
    expect(await db.product.count({ where: { sourceUrl } })).toBe(1);
  });

  it("обогащение: specs/sourceCodes сохраняются, оригинал EN фиксируется, searchTerms построен", async () => {
    const sourceUrl = `${fixtures.drafts.create.request.sourceUrl}-ENRICH`;
    const request = {
      ...fixtures.drafts.create.request,
      sourceUrl,
      name: "Barbie Dreamhouse 2024 Playset",
      brand: "Barbie",
      specs: {
        character: "Barbie",
        productLine: "Dreamhouse",
        material: "Plastic",
        releaseYear: 2024,
        dimensions: { heightIn: 11.5 },
      },
      sourceCodes: { amazon: "B0ABCD1234", upc: "0887961701234" },
    };
    const response = await callInternalRoute(DRAFTS_PATH, "POST", request);
    expect(response.status).toBe(fixtures.drafts.create.createStatus);

    const body = response.body as Record<string, unknown>;
    const productIdName = fieldsOf(fixtures.forms.draftCreateResponse)[0];
    const productId = body[productIdName] as number;

    const product = await db.product.findUnique({
      where: { id: productId },
      select: {
        name: true,
        brand: true,
        brandOriginal: true,
        sourceName: true,
        sourceDescription: true,
        specs: true,
        sourceCodes: true,
        searchTerms: true,
      },
    });
    expect(product?.sourceName).toBe(request.name);
    expect(product?.brand).toBe("Barbie");
    expect(product?.brandOriginal).toBe("Barbie");

    const specs = JSON.parse(product?.specs ?? "{}") as Record<string, unknown>;
    expect(specs.character).toBe("Barbie");
    expect(specs.releaseYear).toBe(2024);
    // Метрические габариты пересчитаны из имперских на сервере
    expect(specs.dimensions).toMatchObject({ heightIn: 11.5, heightCm: 29.2 });

    const codes = JSON.parse(product?.sourceCodes ?? "{}") as Record<string, unknown>;
    expect(codes).toEqual({ amazon: "B0ABCD1234", upc: "0887961701234" });

    const terms = JSON.parse(product?.searchTerms ?? "[]") as string[];
    expect(terms).toContain("barbie dreamhouse 2024 playset");
    expect(terms).toContain("barbie");
    expect(terms).toContain("dreamhouse");
  });

  it("обогащение: невалидный specs отклоняется — 400 VALIDATION_ERROR", async () => {
    const sourceUrl = `${fixtures.drafts.create.request.sourceUrl}-BADSPECS`;
    const response = await callInternalRoute(DRAFTS_PATH, "POST", {
      ...fixtures.drafts.create.request,
      sourceUrl,
      specs: { releaseYear: "не число" },
    });
    expect(response.status).toBe(400);
    const body = response.body as { error?: { code?: string } };
    expect(body.error?.code).toBe("VALIDATION_ERROR");
  });

  it("гонка: параллельные POST с одинаковым sourceUrl — один productId, ровно один товар", async () => {
    const sourceUrl = `${fixtures.drafts.create.request.sourceUrl}-RACE`;
    const request = { ...fixtures.drafts.create.request, sourceUrl, name: "Гоночный товар" };
    const [a, b] = await Promise.all([
      callInternalRoute(DRAFTS_PATH, "POST", request),
      callInternalRoute(DRAFTS_PATH, "POST", request),
    ]);
    const productIdName = fieldsOf(fixtures.forms.draftCreateResponse)[0];
    const aId = (a.body as Record<string, unknown>)[productIdName];
    const bId = (b.body as Record<string, unknown>)[productIdName];
    expect(new Set([aId, bId]).size).toBe(1);
    expect(await db.product.count({ where: { sourceUrl } })).toBe(1);
  });

  it("без подписи — статус из errors.unauthorized.status, форма ошибки {error:{code,message}}", async () => {
    const response = await callInternalRoute(
      DRAFTS_PATH,
      "POST",
      { sourceUrl: `${fixtures.drafts.create.request.sourceUrl}-NOAUTH`, name: "X" },
      { signed: false },
    );
    expect(response.status).toBe(fixtures.errors.unauthorized.status);
    expectKeys("error", response.body, fixtures.forms.error);
  });
});

describe("lookup — POST /api/internal/catalog/lookup", () => {
  it("по 1 URL: found по sourceUrl", async () => {
    const lookupUrl = fixtures.lookup.request.urls[0];
    const draft = await callInternalRoute(DRAFTS_PATH, "POST", {
      sourceUrl: lookupUrl,
      sourceSite: "walmart",
      name: "Товар для lookup",
    });
    const productId = (draft.body as Record<string, unknown>)[fieldsOf(fixtures.forms.draftCreateResponse)[0]];
    const response = await callInternalRoute(LOOKUP_PATH, "POST", fixtures.lookup.request);
    expect(response.status).toBe(fixtures.lookup.status);
    expectKeys("lookup", response.body, fixtures.forms.draftLookupResponse);
    const found = (response.body as Record<string, unknown>).found as Record<string, number>;
    expect(found[lookupUrl]).toBe(productId);
  });

  it("по 50 URL — 200 (опциональные совпадения не обязательны)", async () => {
    const urls = Array.from({ length: 50 }, (_, index) => `https://amazon.com/dp/B-${index}`);
    const response = await callInternalRoute(LOOKUP_PATH, "POST", { urls });
    expect(response.status).toBe(fixtures.lookup.status);
    expect((response.body as Record<string, unknown>).found).toEqual({});
  });

  it("51 URL — 400", async () => {
    const urls = Array.from({ length: 51 }, (_, index) => `https://amazon.com/dp/B-51-${index}`);
    const response = await callInternalRoute(LOOKUP_PATH, "POST", { urls });
    expect(response.status).toBe(fixtures.errors.badRequest.status);
  });

  it("пустой массив — 400", async () => {
    const response = await callInternalRoute(LOOKUP_PATH, "POST", { urls: [] });
    expect(response.status).toBe(fixtures.errors.badRequest.status);
  });
});

describe("products/[id]/images — POST (внутренний API каталога)", () => {
  async function draftProductId(): Promise<number> {
    const response = await callInternalRoute(DRAFTS_PATH, "POST", {
      sourceUrl: `${fixtures.drafts.create.request.sourceUrl}-IMG-${Math.floor(Math.random() * 1e9)}`,
      sourceSite: fixtures.drafts.create.request.sourceSite,
      name: "Товар с картинками",
    });
    return (response.body as Record<string, unknown>)[fieldsOf(fixtures.forms.draftCreateResponse)[0]] as number;
  }

  it("дедуп по sha256 и url: повтор — created 0; главная не меняется", async () => {
    const productId = await draftProductId();
    const path = `/api/internal/catalog/products/${productId}/images`;
    const request = { images: [fixtures.images.first.request.images[0]] };
    const createdName = fieldsOf(fixtures.forms.imagesRegisterResponse)[1];
    const first = await callInternalRoute(path, "POST", request);
    expect(first.status).toBe(fixtures.images.first.status);
    expectKeys("images", first.body, fixtures.forms.imagesRegisterResponse);
    expect((first.body as Record<string, unknown>)[createdName]).toBe(fixtures.images.first.response.created);

    const mainBefore = await db.product.findUnique({ where: { id: productId }, select: { image: true } });
    expect(mainBefore?.image).toBe(request.images[0].url);

    const second = await callInternalRoute(path, "POST", request);
    expect((second.body as Record<string, unknown>)[createdName]).toBe(fixtures.images.repeat.response.created);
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
    const createdName = fieldsOf(fixtures.forms.imagesRegisterResponse)[1];
    expect((response.body as Record<string, unknown>)[createdName]).toBe(1);
    const main = await db.product.findUnique({ where: { id: productId }, select: { image: true } });
    expect(main?.image).toBe("/images/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.webp");
    const all = await db.productImage.findMany({ where: { productId } });
    expect(all.filter((row) => row.isMain)).toHaveLength(1);
  });

  it("404 для несуществующего товара", async () => {
    const response = await callInternalRoute("/api/internal/catalog/products/999999/images", "POST", {
      images: [{ url: `/images/uploads/${"d".repeat(64)}.webp`, sha256: "d".repeat(64), isMain: false, sortOrder: 0 }],
    });
    expect(response.status).toBe(fixtures.errors.notFound.status);
    expectKeys("error", response.body, fixtures.forms.error);
  });

  it("URL изображения должен быть /images/uploads/<sha256>.webp — 400 иначе", async () => {
    const productId = await draftProductId();
    const response = await callInternalRoute(`/api/internal/catalog/products/${productId}/images`, "POST", {
      images: [{ url: "/images/uploads/not-a-hash.webp", sha256: "e".repeat(64), isMain: false, sortOrder: 0 }],
    });
    expect(response.status).toBe(fixtures.errors.badRequest.status);
  });

  it("общий лимит 12 на товар: при 14 картинках — created = 12, ignored = 2", async () => {
    const productId = await draftProductId();
    const path = `/api/internal/catalog/products/${productId}/images`;
    const [, createdName, ignoredName, maxImagesName] = fieldsOf(fixtures.forms.imagesRegisterResponse);
    const images = Array.from({ length: 14 }, (_, index) => {
      const hash = createHash("sha256").update(`limit-${index}`).digest("hex");
      return { url: `/images/uploads/${hash}.webp`, sha256: hash, isMain: false, sortOrder: index };
    });
    const response = await callInternalRoute(path, "POST", { images });
    expect(response.body).toMatchObject({ [createdName]: 12, [ignoredName]: 2, [maxImagesName]: 12 });
    expect(await db.productImage.count({ where: { productId } })).toBe(12);
  });
});

describe("products/[id]/scrape-data — PATCH (внутренний API каталога)", () => {
  async function draftProduct(): Promise<number> {
    const response = await callInternalRoute(DRAFTS_PATH, "POST", {
      sourceUrl: `${fixtures.drafts.create.request.sourceUrl}-SCRAPE-${Math.floor(Math.random() * 1e9)}`,
      sourceSite: "amazon",
      name: "Товар для scrape-data",
    });
    return (response.body as Record<string, unknown>)[fieldsOf(fixtures.forms.draftCreateResponse)[0]] as number;
  }

  it("strict: отвергает поля из scrapeData.rejectedFields — 400", async () => {
    const productId = await draftProduct();
    for (const field of fixtures.scrapeData.rejectedFields) {
      const response = await callInternalRoute(
        `/api/internal/catalog/products/${productId}/scrape-data`,
        "PATCH",
        { [field]: "запрещённое значение" },
      );
      expect(response.status).toBe(fixtures.errors.badRequest.status);
      expectKeys("error", response.body, fixtures.forms.error);
    }
  });

  it("valid: обновляет originalPrice/originalCurrency/name/description/lastScrapedAt — 200", async () => {
    const productId = await draftProduct();
    const response = await callInternalRoute(
      `/api/internal/catalog/products/${productId}/scrape-data`,
      "PATCH",
      fixtures.scrapeData.validRequest,
    );
    expect(response.status).toBe(fixtures.scrapeData.status);
    expectKeys("scrapeData", response.body, fixtures.forms.scrapeDataResponse);
    const product = await db.product.findUnique({
      where: { id: productId },
      select: { originalPrice: true, originalCurrency: true, name: true, description: true, lastScrapedAt: true },
    });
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
    expect(first.status).toBe(fixtures.scrapeData.status);
    const afterFirst = await db.product.findUnique({ where: { id: productId }, select: { description: true } });
    expect(afterFirst?.description).toBe("Описание из descriptionIfEmpty");

    const second = await callInternalRoute(`/api/internal/catalog/products/${productId}/scrape-data`, "PATCH", {
      descriptionIfEmpty: "Игнорируется — уже есть",
    });
    expect(second.status).toBe(fixtures.scrapeData.status);
    const afterSecond = await db.product.findUnique({ where: { id: productId }, select: { description: true } });
    expect(afterSecond?.description).toBe("Описание из descriptionIfEmpty");
  });

  it("404 для несуществующего товара", async () => {
    const response = await callInternalRoute("/api/internal/catalog/products/999999/scrape-data", "PATCH", { originalPrice: 1 });
    expect(response.status).toBe(fixtures.errors.notFound.status);
    expectKeys("error", response.body, fixtures.forms.error);
  });
});

describe("контрактная согласованность внутреннего API (tests/contract/internal-catalog.json)", () => {
  it("принятые фикстурами запросы проходят внутренний API и ответы совпадают с формой", async () => {
    const sourceUrl = `${fixtures.drafts.create.request.sourceUrl}-CONTRACT`;
    const drafts = await callInternalRoute(DRAFTS_PATH, "POST", { ...fixtures.drafts.create.request, sourceUrl });
    expect(drafts.status).toBe(fixtures.drafts.create.createStatus);
    expectKeys("drafts.create", drafts.body, fixtures.forms.draftCreateResponse);
    const productId = (drafts.body as Record<string, unknown>)[fieldsOf(fixtures.forms.draftCreateResponse)[0]] as number;

    const lookup = await callInternalRoute(LOOKUP_PATH, "POST", fixtures.lookup.request);
    expect(lookup.status).toBe(fixtures.lookup.status);
    expectKeys("lookup", lookup.body, fixtures.forms.draftLookupResponse);

    const images = await callInternalRoute(`/api/internal/catalog/products/${productId}/images`, "POST", fixtures.images.first.request);
    expect(images.status).toBe(fixtures.images.first.status);
    expectKeys("images", images.body, fixtures.forms.imagesRegisterResponse);
    expect((images.body as Record<string, unknown>)[fieldsOf(fixtures.forms.imagesRegisterResponse)[1]]).toBe(
      fixtures.images.first.response.created,
    );

    const scrape = await callInternalRoute(
      `/api/internal/catalog/products/${productId}/scrape-data`,
      "PATCH",
      fixtures.scrapeData.validRequest,
    );
    expect(scrape.status).toBe(fixtures.scrapeData.status);
    expectKeys("scrapeData", scrape.body, fixtures.forms.scrapeDataResponse);
  });
});

describe("draft — категория «Импорт» (B3)", () => {
  it("draft — категория «Импорт» (slug и name)", async () => {
    const first = await callInternalRoute(DRAFTS_PATH, "POST", {
      ...fixtures.drafts.create.request,
      sourceUrl: `${fixtures.drafts.create.request.sourceUrl}-CAT`,
    });
    expect(first.status).toBe(fixtures.drafts.create.createStatus);
    const productId = (first.body as Record<string, unknown>)[fieldsOf(fixtures.forms.draftCreateResponse)[0]] as number;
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
    expect(response.status).toBe(fixtures.errors.badRequest.status);
  });

  it("scrape-data — descriptionIfEmpty — заполняет только пустое описание", async () => {
    const id = await createRow({});
    const ok = await callInternalRoute(`/api/internal/catalog/products/${id}/scrape-data`, "PATCH", { descriptionIfEmpty: "Описание через descriptionIfEmpty" });
    expect(ok.status).toBe(fixtures.scrapeData.status);
    const row = await db.product.findUnique({ where: { id }, select: { description: true } });
    expect(row?.description).toBe("Описание через descriptionIfEmpty");
    const second = await callInternalRoute(`/api/internal/catalog/products/${id}/scrape-data`, "PATCH", { descriptionIfEmpty: "Другое описание" });
    expect(second.status).toBe(fixtures.scrapeData.status);
    const after = await db.product.findUnique({ where: { id }, select: { description: true } });
    expect(after?.description).toBe("Описание через descriptionIfEmpty");
  });

  it("scrape-data — главная картинка (Product.image) не меняется", async () => {
    const id = await createRow({ image: "/images/uploads/main.png" });
    const response = await callInternalRoute(`/api/internal/catalog/products/${id}/scrape-data`, "PATCH", { originalPrice: 100 });
    expect(response.status).toBe(fixtures.scrapeData.status);
    const row = await db.product.findUnique({ where: { id }, select: { image: true } });
    expect(row?.image).toBe("/images/uploads/main.png");
  });

  it("scrape-data — specs/sourceCodes сохраняются, searchTerms пересобирается (этап 9)", async () => {
    const id = await createRow({
      name: "Barbie Dreamhouse 2024",
      brand: "Barbie",
      brandOriginal: "Barbie",
      sourceName: "Barbie Dreamhouse 2024",
      specs: "",
      searchTerms: "",
    });
    const response = await callInternalRoute(`/api/internal/catalog/products/${id}/scrape-data`, "PATCH", {
      specs: { character: "Barbie", productLine: "Dreamhouse", releaseYear: 2024 },
      sourceCodes: { amazon: "B0ABCD1234" },
    });
    expect(response.status).toBe(fixtures.scrapeData.status);

    const row = await db.product.findUnique({
      where: { id },
      select: { specs: true, sourceCodes: true, searchTerms: true },
    });
    const specs = JSON.parse(row?.specs ?? "{}") as Record<string, unknown>;
    expect(specs).toMatchObject({ character: "Barbie", releaseYear: 2024 });
    expect(JSON.parse(row?.sourceCodes ?? "{}")).toEqual({ amazon: "B0ABCD1234" });

    const terms = JSON.parse(row?.searchTerms ?? "[]") as string[];
    // Индекс пересобран из объединённых полей (name из БД + character из specs)
    expect(terms).toContain("barbie");
    expect(terms).toContain("dreamhouse");
  });

  it("scrape-data — price в specs числом вне диапазона отклоняется (400)", async () => {
    const id = await createRow({});
    const response = await callInternalRoute(`/api/internal/catalog/products/${id}/scrape-data`, "PATCH", {
      specs: { releaseYear: 999 },
    });
    expect(response.status).toBe(400);
  });
});

describe("spec-options — GET /api/internal/catalog/spec-options (этап 9)", () => {
  it("подписанный GET возвращает словарь; countryOfOrigin досеивается", async () => {
    const headers = new Headers(signInternal("GET", SPEC_OPTIONS_PATH));
    const request = new Request(new URL(SPEC_OPTIONS_PATH, "http://127.0.0.1:3000"), {
      method: "GET",
      headers,
    });
    const { GET } = await import("../../src/app/api/internal/catalog/spec-options/route");
    const response = await GET(request);

    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: Array<{ field: string; value: string }> };
    expect(Array.isArray(body.items)).toBe(true);
    expect(body.items.length).toBeGreaterThan(0);

    const countries = body.items.filter((item) => item.field === "countryOfOrigin");
    expect(countries.length).toBeGreaterThan(0);
    expect(countries.some((item) => item.value === "Китай")).toBe(true);
  });

  it("без подписи — 401", async () => {
    const request = new Request(new URL(SPEC_OPTIONS_PATH, "http://127.0.0.1:3000"), {
      method: "GET",
    });
    const { GET } = await import("../../src/app/api/internal/catalog/spec-options/route");
    const response = await GET(request);
    expect(response.status).toBe(fixtures.errors.unauthorized.status);
  });
});

describe("самопроверка «имена полей берутся из фикстуры»", () => {
  it("подмена имени поля в копии фикстуры — сверка падает", async () => {
    const draft = await callInternalRoute(DRAFTS_PATH, "POST", {
      ...fixtures.drafts.create.request,
      sourceUrl: `${fixtures.drafts.create.request.sourceUrl}-SELFCHECK`,
    });
    const actual = draft.body as Record<string, unknown>;
    const tampered = { ...(fixtures.forms.draftCreateResponse as Record<string, unknown>) };
    const [firstKey] = Object.keys(tampered);
    const tamperedKey = `${firstKey}_tampered`;
    delete tampered[firstKey];
    tampered[tamperedKey] = "number";
    expect(() => expectKeys("drafts.create", actual, tampered)).toThrow();
  });
});
