import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FakeSite, assertBodyShape } from "./helpers/fake-site";
import { env } from "../../src/lib/env";
import { createDraft, lookup, registerImages, updateScrapeData } from "../../src/lib/siteApi";
import fixtures from "../../../../tests/contract/internal-catalog.json";

/**
 * siteApi — клиент внутреннего API сайта (src/lib/siteApi.ts).
 *
 * Проверяет, что разобранные ответы siteApi совпадают с формой из фикстура
 * tests/contract/internal-catalog.json: имена полей (productId, existed,
 * created, found, ...) читаются из фикстуры по именам.
 */

type Shape = Record<string, unknown>;

/** Имена полей формы — ключи фикстуры (через Object.keys, не строковые литералы). */
function fieldsOf(form: Shape): string[] {
  return Object.keys(form);
}

/**
 * Значение поля объекта по имени.
 *
 * Имя приходит из фикстуры строкой, а тип ответа — узкий объект
 * ({ productId, existed }), поэтому обращение идёт через Record<string, unknown>.
 */
function field(source: object, name: string): unknown {
  return (source as Record<string, unknown>)[name];
}

describe("siteApi — разбор ответов фейкового сайта по форме фикстуры", () => {
  let site: FakeSite;
  const originalSiteUrl = process.env.SITE_INTERNAL_URL ?? "";

  beforeAll(async () => {
    site = await FakeSite.start();
    (env as unknown as { SITE_INTERNAL_URL: string }).SITE_INTERNAL_URL = site.url;
  });

  afterAll(async () => {
    (env as unknown as { SITE_INTERNAL_URL: string }).SITE_INTERNAL_URL = originalSiteUrl;
    await site.close();
  });

  it("createDraft: поля productId и existed — имена и значения из формы фикстуры (drafts.create)", async () => {
    const result = await createDraft(fixtures.drafts.create.request);
    const form = fixtures.forms.draftCreateResponse;
    assertBodyShape("drafts.create", result, form);
    const [productIdName, existedName] = fieldsOf(form);
    expect(field(result, productIdName)).toBe(fixtures.drafts.create.response.productId);
    expect(field(result, existedName)).toBe(fixtures.drafts.create.response.existed);
  });

  it("createDraft (повтор): existed — из формы фикстуры (drafts.repeat)", async () => {
    const result = await createDraft(fixtures.drafts.create.request);
    const form = fixtures.forms.draftCreateResponse;
    assertBodyShape("drafts.repeat", result, form);
    const [productIdName, existedName] = fieldsOf(form);
    expect(field(result, productIdName)).toBe(fixtures.drafts.create.response.productId);
    expect(field(result, existedName)).toBe(fixtures.drafts.repeat.response.existed);
  });

  it("registerImages: created — из формы фикстуры (images.first / images.repeat)", async () => {
    const productId = fixtures.drafts.create.response.productId;
    const form = fixtures.forms.imagesRegisterResponse;
    const [, createdName] = fieldsOf(form);

    const first = await registerImages(productId, fixtures.images.first.request.images);
    assertBodyShape("images", first, form);
    expect(field(first, createdName)).toBe(fixtures.images.first.response.created);

    const repeat = await registerImages(productId, fixtures.images.repeat.request.images);
    assertBodyShape("images", repeat, form);
    expect(field(repeat, createdName)).toBe(fixtures.images.repeat.response.created);
  });

  it("lookup: found — из формы фикстуры", async () => {
    const found = await lookup(fixtures.lookup.request.urls);
    expect(found).toEqual(fixtures.lookup.response.found);
  });

  it("updateScrapeData: productId — из формы фикстуры", async () => {
    const result = await updateScrapeData(
      fixtures.drafts.create.response.productId,
      fixtures.scrapeData.validRequest,
    );
    const form = fixtures.forms.scrapeDataResponse;
    assertBodyShape("scrapeData", result, form);
    expect(field(result, fieldsOf(form)[0])).toBe(fixtures.drafts.create.response.productId);
  });

  it("самопроверка «имена полей берутся из фикстуры»: подмена имени в копии — сверка падает", () => {
    const tampered = { ...(fixtures.forms.draftCreateResponse as Record<string, string>) };
    const [firstKey] = Object.keys(tampered);
    const tamperedKey = `${firstKey}_tampered`;
    delete tampered[firstKey];
    tampered[tamperedKey] = "number";
    expect(() => assertBodyShape("drafts.create", { productId: 1, existed: false }, tampered)).toThrow();
  });
});
