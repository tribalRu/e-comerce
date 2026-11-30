import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as translateProduct } from "@/app/api/products/[id]/translate/route";
import { POST as chooseCandidate } from "@/app/api/importer/candidates/[id]/[action]/route";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { db } from "@/lib/db";
import { createDraftProduct } from "./helpers/db-helpers";
import { FakeImporter } from "./helpers/fake-importer";

/**
 * Ручной перевод карточки: POST /api/products/[id]/translate (этап 9).
 *
 * Эндпоинт связывает каталог сайта и importer'а: он читает EN-оригинал
 * товара, просит importer перевести и применяет результат. Отдельно проверяется
 * таймаут прокси: перевод — это LLM-вызов (до 120 с у провайдера), поэтому
 * прокси не должен обрывать запрос на общем таймауте 5 с.
 */

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { origin: ORIGIN, host: "localhost:3000" };
const ADMIN_COOKIE_HEADER = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;
const originalImporterUrl = process.env.IMPORTER_URL;
const originalLongTimeout = process.env.IMPORTER_LONG_TIMEOUT_MS;

let fake: FakeImporter | null = null;

afterEach(async () => {
  vi.restoreAllMocks();
  process.env.IMPORTER_URL = originalImporterUrl;
  if (originalLongTimeout === undefined) {
    delete process.env.IMPORTER_LONG_TIMEOUT_MS;
  } else {
    process.env.IMPORTER_LONG_TIMEOUT_MS = originalLongTimeout;
  }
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

function translateRequest(id: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`${ORIGIN}/api/products/${id}/translate`, {
    method: "POST",
    headers: { cookie: ADMIN_COOKIE_HEADER, ...ORIGIN_HEADERS, ...headers },
  });
}

describe("POST /api/products/[id]/translate", () => {
  it("без админской cookie → 401", async () => {
    await startFake();
    const response = await translateProduct(
      new NextRequest(`${ORIGIN}/api/products/1/translate`, {
        method: "POST",
        headers: ORIGIN_HEADERS,
      }),
      { params: Promise.resolve({ id: "1" }) },
    );

    expect(response.status).toBe(401);
  });

  it("для товара без sourceName → 400 NO_SOURCE_NAME", async () => {
    await startFake();
    const id = await createDraftProduct({ sourceUrl: "https://www.amazon.com/dp/B0TR1" });

    const response = await translateProduct(translateRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(400);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: { code: "NO_SOURCE_NAME" } });
  });

  it("переводчики не настроены → 200 с понятной причиной, а не 502", async () => {
    const importer = await startFake();
    importer.setTranslateResult({
      translated: false,
      reason: "Переводчики не настроены или SCRAPER_MODE=stub",
    });
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TR2",
      sourceName: "Barbie Dreamtop Doll",
    });

    const response = await translateProduct(translateRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ translated: false });
    expect((body as { reason?: string }).reason).toContain("Переводчики");
  });

  it("ошибка importer 500 → 502 IMPORTER_BAD_GATEWAY", async () => {
    const importer = await startFake();
    importer.setTranslateResult(
      { error: { code: "INTERNAL_ERROR", message: "Внутренняя ошибка сервера" } },
      { status: 500 },
    );
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TR3",
      sourceName: "Barbie Dreamtop Doll",
    });

    const response = await translateProduct(translateRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(502);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: { code: "IMPORTER_BAD_GATEWAY" } });
  });

  it("перевод применяется к товару: RU-имя, бренд, translatedAt и searchTerms", async () => {
    const importer = await startFake();
    importer.setTranslateResult({
      translated: true,
      nameRu: "Кукла Barbie Dreamtop",
      descriptionRu: "Кукла с набором аксессуаров.",
      brandRu: "Барби",
      specs: { dollType: "Кукла" },
      warnings: [],
      provider: "openai-compat",
    });
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TR4",
      sourceName: "Barbie Dreamtop Doll",
      sourceDescription: "Dreamtop doll with playset",
      brand: "Barbie",
      brandOriginal: "Barbie",
    });

    const response = await translateProduct(translateRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(200);
    const product = await db.product.findUnique({ where: { id } });
    expect(product?.name).toBe("Кукла Barbie Dreamtop");
    expect(product?.brand).toBe("Барби");
    expect(product?.translatedAt).not.toBeNull();
    expect(product?.sourceName).toBe("Barbie Dreamtop Doll");
    // searchTerms — JSON-массив вариантов поиска в нижнем регистре:
    // RU-имя, транслит и EN-оригинал.
    const terms = JSON.parse(product?.searchTerms ?? "[]") as string[];
    expect(terms).toContain("кукла barbie dreamtop");
    expect(terms).toContain("kukla barbie dreamtop");
    expect(terms).toContain("barbie dreamtop doll");
  });

  it("перевод сохраняется как вариант translation", async () => {
    const importer = await startFake();
    importer.setTranslateResult({
      translated: true,
      nameRu: "Кукла Barbie Dreamtop",
      descriptionRu: "Кукла с набором аксессуаров.",
      brandRu: "Барби",
      warnings: [],
      provider: "openai-compat",
    });
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TR7",
      sourceName: "Barbie Dreamtop Doll",
      sourceDescription: "Dreamtop doll with playset",
    });

    const response = await translateProduct(translateRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(200);
    const rows = await db.productSource.findMany({
      where: { productId: id, source: "translation" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "translation",
      url: "",
      status: "ok",
      error: null,
      name: "Кукла Barbie Dreamtop",
      description: "Кукла с набором аксессуаров.",
      photos: "[]",
    });
    expect(rows[0].fetchedAt).not.toBeNull();
  });

  it("повторный перевод обновляет вариант, а не создаёт второй", async () => {
    const importer = await startFake();
    importer.setTranslateResult({
      translated: true,
      nameRu: "Кукла Barbie Dreamtop",
      descriptionRu: "Первый перевод.",
    });
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TR8",
      sourceName: "Barbie Dreamtop Doll",
    });
    const params = { params: Promise.resolve({ id: String(id) }) };

    const first = await translateProduct(translateRequest(String(id)), params);
    expect(first.status).toBe(200);

    importer.setTranslateResult({
      translated: true,
      nameRu: "Кукла Barbie Fashion",
      descriptionRu: "Второй перевод.",
    });
    const second = await translateProduct(translateRequest(String(id)), params);
    expect(second.status).toBe(200);

    const rows = await db.productSource.findMany({
      where: { productId: id, source: "translation" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      url: "",
      name: "Кукла Barbie Fashion",
      description: "Второй перевод.",
    });
  });

  it("без перевода вариант не меняется", async () => {
    const importer = await startFake();
    importer.setTranslateResult({
      translated: false,
      reason: "Переводчики не настроены",
    });
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TR9",
      sourceName: "Barbie Dreamtop Doll",
    });
    const params = { params: Promise.resolve({ id: String(id) }) };

    const response = await translateProduct(translateRequest(String(id)), params);
    expect(response.status).toBe(200);
    expect(
      await db.productSource.count({ where: { productId: id, source: "translation" } }),
    ).toBe(0);

    // Прежний вариант (он мог остаться от прошлого перевода) не меняется.
    const fetchedAt = new Date("2020-01-01T00:00:00.000Z");
    await db.productSource.create({
      data: {
        productId: id,
        source: "translation",
        url: "",
        status: "ok",
        name: "Прежнее имя",
        description: "Прежний текст",
        fetchedAt,
      },
    });

    const second = await translateProduct(translateRequest(String(id)), params);
    expect(second.status).toBe(200);

    const rows = await db.productSource.findMany({
      where: { productId: id, source: "translation" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: "ok",
      name: "Прежнее имя",
      description: "Прежний текст",
    });
    expect(rows[0].fetchedAt).toEqual(fetchedAt);
  });

  it("перевод без nameRu и descriptionRu оставляет прежние значения", async () => {
    const importer = await startFake();
    importer.setTranslateResult({ translated: true, warnings: [], provider: "openai-compat" });
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TRA",
      sourceName: "Barbie Dreamtop Doll",
      name: "Прежнее имя",
      description: "Прежнее описание",
    });

    const response = await translateProduct(translateRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(200);
    const product = await db.product.findUnique({ where: { id } });
    expect(product?.name).toBe("Прежнее имя");
    expect(product?.description).toBe("Прежнее описание");

    const rows = await db.productSource.findMany({
      where: { productId: id, source: "translation" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "Прежнее имя",
      description: "Прежнее описание",
    });
  });

  it("неожиданная ошибка логируется в консоль", async () => {
    const importer = await startFake();
    importer.setTranslateResult({
      translated: true,
      nameRu: "Кукла Barbie Dreamtop",
      descriptionRu: "Кукла с набором аксессуаров.",
    });
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TRB",
      sourceName: "Barbie Dreamtop Doll",
    });
    const failure = new Error("БД недоступна");
    vi.spyOn(db.product, "update").mockRejectedValueOnce(failure);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await translateProduct(translateRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(502);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toBe("POST /api/products/[id]/translate:");
    expect(log.mock.calls[0][1]).toBe(failure);
  });

  it("перевод дольше 5 секунд не обрывается таймаутом прокси", async () => {
    const importer = await startFake();
    importer.setTranslateResult(
      { translated: false, reason: "Переводчики не настроены" },
      { delayMs: 6_000 },
    );
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TR5",
      sourceName: "Barbie Dreamtop Doll",
    });

    const response = await translateProduct(translateRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(200);
  }, 30_000);

  it("таймаут прокси перевода настраивается через IMPORTER_LONG_TIMEOUT_MS", async () => {
    const importer = await startFake();
    importer.setTranslateResult(
      { translated: false, reason: "Переводчики не настроены" },
      { delayMs: 500 },
    );
    process.env.IMPORTER_LONG_TIMEOUT_MS = "200";
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TR6",
      sourceName: "Barbie Dreamtop Doll",
    });

    const response = await translateProduct(translateRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(503);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: { code: "IMPORTER_UNAVAILABLE" } });
  });
});

describe("POST /api/importer/candidates/[id]/choose — долгая загрузка фото", () => {
  it("приём кандидата дольше 5 секунд не обрывается таймаутом прокси", async () => {
    const importer = await startFake();
    importer.setCandidateChooseResult(
      { candidateId: 1, status: "chosen", registered: 1 },
      { delayMs: 6_000 },
    );

    const response = await chooseCandidate(
      new NextRequest(`${ORIGIN}/api/importer/candidates/1/choose`, {
        method: "POST",
        headers: { cookie: ADMIN_COOKIE_HEADER, ...ORIGIN_HEADERS },
      }),
      { params: Promise.resolve({ id: "1", action: "choose" }) },
    );

    expect(response.status).toBe(200);
  }, 30_000);
});
