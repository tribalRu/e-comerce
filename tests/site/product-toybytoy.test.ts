import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST as takeToybytoy } from "@/app/api/products/[id]/toybytoy/route";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { db } from "@/lib/db";
import { createDraftProduct } from "./helpers/db-helpers";
import { FakeImporter } from "./helpers/fake-importer";

/**
 * Ручной перенос описания с toybytoy: POST /api/products/[id]/toybytoy.
 *
 * Маршрут связывает карточку товара и importer'а: importer разбирает статью
 * по ссылке, сайт записывает текст в описание. Имя, EN-оригинал и прочие поля
 * товара не меняются.
 */

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { origin: ORIGIN, host: "localhost:3000" };
const ADMIN_COOKIE_HEADER = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;
const ARTICLE_URL = "https://www.toybytoy.com/doll/Barbie-Atelier-2";
const originalImporterUrl = process.env.IMPORTER_URL;

let fake: FakeImporter | null = null;

afterEach(async () => {
  process.env.IMPORTER_URL = originalImporterUrl;
  if (fake) {
    await fake.stopAndRestart();
    fake = null;
  }
});

async function startFake(): Promise<FakeImporter> {
  fake = await FakeImporter.start();
  process.env.IMPORTER_URL = fake.url;
  return fake;
}

function toybytoyRequest(
  id: string,
  body: unknown,
  headers: Record<string, string> = {},
): NextRequest {
  return new NextRequest(`${ORIGIN}/api/products/${id}/toybytoy`, {
    method: "POST",
    headers: {
      cookie: ADMIN_COOKIE_HEADER,
      "content-type": "application/json",
      ...ORIGIN_HEADERS,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/products/[id]/toybytoy", () => {
  it("без админской cookie → 401", async () => {
    await startFake();

    const response = await takeToybytoy(
      new NextRequest(`${ORIGIN}/api/products/1/toybytoy`, {
        method: "POST",
        headers: { "content-type": "application/json", ...ORIGIN_HEADERS },
        body: JSON.stringify({ url: ARTICLE_URL }),
      }),
      { params: Promise.resolve({ id: "1" }) },
    );

    expect(response.status).toBe(401);
  });

  it("текст статьи записывается в описание, остальные поля не меняются", async () => {
    const importer = await startFake();
    importer.setToybytoyResult({
      title: "Barbie Atelier #2",
      description: "Вторая кукла серии Barbie Atelier — в серебристом платье.",
    });
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TBT1",
      sourceName: "Barbie Atelier Doll #2",
      sourceDescription: "Barbie Atelier doll 2 with silver dress",
      description: "Машинный перевод описания",
      name: "Кукла Barbie Atelier #2",
    });

    const response = await takeToybytoy(toybytoyRequest(String(id), { url: ARTICLE_URL }), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      title: "Barbie Atelier #2",
    });

    const product = await db.product.findUnique({ where: { id } });
    expect(product?.description).toBe(
      "Вторая кукла серии Barbie Atelier — в серебристом платье.",
    );
    expect(product?.name).toBe("Кукла Barbie Atelier #2");
    expect(product?.sourceName).toBe("Barbie Atelier Doll #2");
    expect(product?.sourceDescription).toBe("Barbie Atelier doll 2 with silver dress");
    expect(product?.translatedAt).toBeNull();
  });

  it("без ссылки → 400", async () => {
    await startFake();
    const id = await createDraftProduct({ sourceUrl: "https://www.amazon.com/dp/B0TBT2" });

    const response = await takeToybytoy(toybytoyRequest(String(id), {}), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(400);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
  });

  it("не-object тело → 400", async () => {
    await startFake();
    const id = await createDraftProduct({ sourceUrl: "https://www.amazon.com/dp/B0TBT6" });

    const response = await takeToybytoy(toybytoyRequest(String(id), null), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(400);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
  });

  it("id=0 → 400", async () => {
    await startFake();

    const response = await takeToybytoy(toybytoyRequest("0", { url: ARTICLE_URL }), {
      params: Promise.resolve({ id: "0" }),
    });

    expect(response.status).toBe(400);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
  });

  it("ссылка не на статью toybytoy: отказ импортёра доходит до админа", async () => {
    const importer = await startFake();
    importer.setToybytoyResult(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Нужна ссылка на статью toybytoy.com вида https://www.toybytoy.com/doll/...",
        },
      },
      { status: 400 },
    );
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TBT7",
      description: "Прежнее описание",
    });

    const response = await takeToybytoy(
      toybytoyRequest(String(id), { url: "https://example.com/article" }),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(400);
    const body: unknown = await response.json();
    expect(body).toMatchObject({
      error: { message: expect.stringContaining("toybytoy.com") },
    });

    const product = await db.product.findUnique({ where: { id } });
    expect(product?.description).toBe("Прежнее описание");
  });

  it("статья не найдена: сообщение импортёра доходит до админа", async () => {
    const importer = await startFake();
    importer.setToybytoyResult(
      { error: { code: "VALIDATION_ERROR", message: "Статья toybytoy не найдена" } },
      { status: 400 },
    );
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TBT3",
      description: "Прежнее описание",
    });

    const response = await takeToybytoy(toybytoyRequest(String(id), { url: ARTICLE_URL }), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(400);
    const body: unknown = await response.json();
    expect(body).toMatchObject({
      error: { message: "Статья toybytoy не найдена" },
    });

    const product = await db.product.findUnique({ where: { id } });
    expect(product?.description).toBe("Прежнее описание");
  });

  it("ошибка importer 500 → 502 IMPORTER_BAD_GATEWAY", async () => {
    const importer = await startFake();
    importer.setToybytoyResult(
      { error: { code: "INTERNAL_ERROR", message: "Внутренняя ошибка сервера" } },
      { status: 500 },
    );
    const id = await createDraftProduct({ sourceUrl: "https://www.amazon.com/dp/B0TBT4" });

    const response = await takeToybytoy(toybytoyRequest(String(id), { url: ARTICLE_URL }), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(502);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: { code: "IMPORTER_BAD_GATEWAY" } });
  });

  it("текст длиннее 2000 символов → 502 и карточка не меняется", async () => {
    const importer = await startFake();
    importer.setToybytoyResult({
      title: "Barbie Atelier #2",
      description: "я".repeat(2001),
    });
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TBT5",
      description: "Прежнее описание",
    });

    const response = await takeToybytoy(toybytoyRequest(String(id), { url: ARTICLE_URL }), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(502);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: { code: "TOYBYTOY_TOO_LONG" } });

    const product = await db.product.findUnique({ where: { id } });
    expect(product?.description).toBe("Прежнее описание");
  });
});
