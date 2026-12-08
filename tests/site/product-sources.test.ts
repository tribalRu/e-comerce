import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as addSource } from "@/app/api/products/[id]/sources/route";
import { DELETE as deleteSource } from "@/app/api/products/[id]/sources/[sourceId]/route";
import { POST as assembleSource } from "@/app/api/products/[id]/sources/assemble/route";
import { GET as getProduct } from "@/app/api/products/[id]/route";
import { db } from "@/lib/db";
import {
  detectProductSource,
  pickVariant,
  SOURCE_PRIORITY,
  truncateToParagraphs,
  type ProductSourceInfo,
} from "@/lib/product-sources";
import { ensureImportSourceRow } from "@/lib/product-source-rows";
import { apiErrorMessage } from "@/lib/product-sources";
import {
  sourceNameLabel,
  sourceVariantLabel,
} from "@/components/shop/admin/import-status";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { createDraftProduct } from "./helpers/db-helpers";
import { FakeImporter } from "./helpers/fake-importer";

/**
 * Настоящий 64-hex sha256 для фикстур фото: схема фото importer'а принимает
 * только такой хеш, а URL хранилища строится ровно из него.
 */
function photoHash(label: string): string {
  return createHash("sha256").update(label).digest("hex");
}

/** Фото источника: URL хранилища соответствует своему sha256. */
function sourcePhoto(label: string, sourceUrl = `https://img/${label}.jpg`) {
  const sha256 = photoHash(label);
  return { url: `/images/uploads/${sha256}.webp`, sha256, sourceUrl };
}

function sourceInfo(
  overrides: Pick<ProductSourceInfo, "id" | "source"> & Partial<ProductSourceInfo>,
): ProductSourceInfo {
  return {
    url: "",
    status: "ok",
    error: null,
    name: null,
    description: null,
    photos: [],
    fetchedAt: null,
    ...overrides,
  };
}

/**
 * Схема вариантов источников товара: строка на ссылку (amazon / youloveit /
 * mattel / toybytoy / перевод). Вариант перевода один на товар — поэтому
 * url = "" (NOT NULL: в SQLite NULL'ы в уникальном индексе считаются разными).
 */
describe("ProductSource — схема вариантов источников", () => {
  it("вариант translation — одна строка на товар", async () => {
    const id = await createDraftProduct({ sourceUrl: "https://www.amazon.com/dp/B0TBT1" });
    await db.productSource.create({ data: { productId: id, source: "translation", url: "" } });

    await expect(
      db.productSource.create({ data: { productId: id, source: "translation", url: "" } }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("у второго товара создаётся своя строка translation", async () => {
    const id = await createDraftProduct({ sourceUrl: "https://www.amazon.com/dp/B0TBT2" });

    await expect(
      db.productSource.create({ data: { productId: id, source: "translation", url: "" } }),
    ).resolves.toMatchObject({ productId: id, source: "translation", url: "" });
  });
});

describe("product-sources", () => {
  it.each([
    ["https://www.amazon.com/dp/B0TBT1", "amazon"],
    ["https://www.walmart.com/ip/x", "walmart"],
    ["https://www.target.com/p/x", "target"],
    ["https://shop.mattel.com/products/x", "mattel"],
    ["https://youloveit.com/dolls/1", "youloveit"],
    ["https://www.toybytoy.com/doll/x", "toybytoy"],
    ["https://example.com/x", null],
    ["https://shop.toybytoy.com/doll/x", null],
    ["not-a-url", null],
  ])("определяет источник %s", (url, expected) => {
    expect(detectProductSource(url)).toBe(expected);
  });

  it("приоритет источников задан явно", () => {
    expect(SOURCE_PRIORITY[0]).toBe("toybytoy");
    expect(SOURCE_PRIORITY.indexOf("youloveit")).toBeLessThan(
      SOURCE_PRIORITY.indexOf("translation"),
    );
    expect(SOURCE_PRIORITY.indexOf("translation")).toBeLessThan(
      SOURCE_PRIORITY.indexOf("mattel"),
    );
    expect(SOURCE_PRIORITY.indexOf("mattel")).toBeLessThan(
      SOURCE_PRIORITY.indexOf("amazon"),
    );
  });

  it("pickVariant берёт первый непустой вариант по приоритету", () => {
    const amazon = sourceInfo({ id: 1, source: "amazon", description: "A" });
    const toybytoy = sourceInfo({ id: 2, source: "toybytoy", description: "T" });

    expect(pickVariant([amazon, toybytoy], "description")).toMatchObject({
      value: "T",
      source: "toybytoy",
      sourceId: 2,
    });
  });

  it("pickVariant пропускает вариант с пустым описанием", () => {
    const amazon = sourceInfo({ id: 1, source: "amazon", description: "A" });
    const toybytoy = sourceInfo({ id: 2, source: "toybytoy", description: "" });

    expect(pickVariant([amazon, toybytoy], "description")).toMatchObject({
      value: "A",
      source: "amazon",
      sourceId: 1,
    });
  });

  it("pickVariant возвращает null, когда подходящих значений нет", () => {
    const amazon = sourceInfo({ id: 1, source: "amazon", description: null });
    const toybytoy = sourceInfo({ id: 2, source: "toybytoy", description: "" });

    expect(pickVariant([amazon, toybytoy], "description")).toBeNull();
  });

  it("pickVariant выбирает значение поля name", () => {
    const amazon = sourceInfo({ id: 1, source: "amazon", name: "A" });
    const toybytoy = sourceInfo({ id: 2, source: "toybytoy", name: "T" });

    expect(pickVariant([amazon, toybytoy], "name")).toMatchObject({
      value: "T",
      source: "toybytoy",
      sourceId: 2,
    });
  });

  it("pickVariant не меняет порядок исходного массива", () => {
    const sources = [
      sourceInfo({ id: 1, source: "amazon", description: "A" }),
      sourceInfo({ id: 2, source: "toybytoy", description: "T" }),
    ];

    pickVariant(sources, "description");

    expect(sources.map((source) => source.id)).toEqual([1, 2]);
  });

  it("длинное описание обрезается по границе абзаца", () => {
    const first = "a".repeat(900);
    const second = "b".repeat(900);
    const third = "c".repeat(900);

    const result = truncateToParagraphs(`${first}\n\n${second}\n\n${third}`, 2000);

    expect(result.length).toBeLessThanOrEqual(2000);
    expect(result).toBe(`${first}\n\n${second}`);
  });

  it("короткий текст возвращается как есть", () => {
    const text = "Короткое описание";

    expect(truncateToParagraphs(text, 100)).toBe(text);
  });

  it("один длинный абзац обрезается по границе слова", () => {
    const result = truncateToParagraphs(
      "This is a very long description without paragraph breaks",
      20,
    );

    expect(result).toBe("This is a very long");
    expect(result.length).toBeLessThanOrEqual(20);
  });

  it("CRLF-разделитель считается границей абзаца", () => {
    expect(truncateToParagraphs("First\r\n\r\nSecond", 5)).toBe("First");
  });

  it("пустой текст остаётся пустым", () => {
    expect(truncateToParagraphs("", 2000)).toBe("");
  });

  it("текст ровно в лимите возвращается как есть", () => {
    const text = "a".repeat(2000);

    expect(truncateToParagraphs(text, 2000)).toBe(text);
  });

  it("текст без пробелов обрезается ровно до лимита", () => {
    expect(truncateToParagraphs("a".repeat(3000), 2000)).toHaveLength(2000);
  });

  it("текст из одних пробелов превращается в пустой", () => {
    expect(truncateToParagraphs(" ".repeat(2001), 2000)).toBe("");
  });

  it("одиночный high-surrogate на границе среза отбрасывается", () => {
    const text = `${"a".repeat(10)}\uD83D\uDE00 tail`;

    expect(truncateToParagraphs(text, 11)).toBe("a".repeat(10));
  });
});

/**
 * Ссылки на источники карточки: админ добавляет и убирает ссылки, по которым
 * импортёр потом собирает варианты имени/описания/фото.
 */
const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { origin: ORIGIN, host: "localhost:3000" };
const ADMIN_COOKIE_HEADER = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;

function addRequest(
  id: string,
  body: unknown,
  headers: Record<string, string> = {},
): NextRequest {
  return new NextRequest(`${ORIGIN}/api/products/${id}/sources`, {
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

function deleteRequest(
  id: string,
  sourceId: string,
  headers: Record<string, string> = {},
): NextRequest {
  return new NextRequest(`${ORIGIN}/api/products/${id}/sources/${sourceId}`, {
    method: "DELETE",
    headers: { cookie: ADMIN_COOKIE_HEADER, ...ORIGIN_HEADERS, ...headers },
  });
}

describe("ссылки на источники", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("без админской cookie → 401 (POST)", async () => {
    const id = await createDraftProduct();

    const response = await addSource(
      new NextRequest(`${ORIGIN}/api/products/${id}/sources`, {
        method: "POST",
        headers: { "content-type": "application/json", ...ORIGIN_HEADERS },
        body: JSON.stringify({ url: "https://youloveit.com/dolls/1" }),
      }),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(401);
  });

  it("без админской cookie → 401 (DELETE)", async () => {
    const id = await createDraftProduct();

    const response = await deleteSource(
      new NextRequest(`${ORIGIN}/api/products/${id}/sources/1`, {
        method: "DELETE",
        headers: { ...ORIGIN_HEADERS },
      }),
      { params: Promise.resolve({ id: String(id), sourceId: "1" }) },
    );

    expect(response.status).toBe(401);
  });

  it("несуществующий товар → 404 (POST)", async () => {
    const response = await addSource(
      addRequest("999999999", { url: "https://youloveit.com/dolls/1" }),
      { params: Promise.resolve({ id: "999999999" }) },
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "NOT_FOUND" },
    });
  });

  it("несуществующий товар → 404 (DELETE)", async () => {
    const response = await deleteSource(deleteRequest("999999999", "1"), {
      params: Promise.resolve({ id: "999999999", sourceId: "1" }),
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "NOT_FOUND" },
    });
  });

  it("нечисловой id → 400", async () => {
    const response = await addSource(
      addRequest("abc", { url: "https://youloveit.com/dolls/1" }),
      { params: Promise.resolve({ id: "abc" }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("нечисловой id источника → 400", async () => {
    const id = await createDraftProduct();

    const response = await deleteSource(deleteRequest(String(id), "abc"), {
      params: Promise.resolve({ id: String(id), sourceId: "abc" }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("нечисловой id товара в DELETE → 400", async () => {
    const response = await deleteSource(deleteRequest("abc", "1"), {
      params: Promise.resolve({ id: "abc", sourceId: "1" }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("неизвестный домен → 400 VALIDATION_ERROR", async () => {
    const id = await createDraftProduct();

    const response = await addSource(
      addRequest(String(id), { url: "https://example.com/x" }),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR", message: "Источник не поддерживается" },
    });
  });

  it("слишком длинная ссылка → 400", async () => {
    const id = await createDraftProduct();
    const longUrl = `https://youloveit.com/${"a".repeat(2048)}`;

    const response = await addSource(addRequest(String(id), { url: longUrl }), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("пробелы вокруг ссылки обрезаются", async () => {
    const id = await createDraftProduct();

    const response = await addSource(
      addRequest(String(id), { url: "  https://youloveit.com/dolls/trim  " }),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      source: { url: "https://youloveit.com/dolls/trim" },
    });
  });

  it("ссылка добавляется → 201 и строка в БД", async () => {
    const id = await createDraftProduct();

    const response = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/1" }),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      source: {
        source: "youloveit",
        url: "https://youloveit.com/dolls/1",
        status: "pending",
        error: null,
        name: null,
        description: null,
        photos: [],
        fetchedAt: null,
      },
    });

    const rows = await db.productSource.findMany({ where: { productId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "youloveit",
      url: "https://youloveit.com/dolls/1",
      status: "pending",
      fetchedAt: null,
    });
  });

  it("та же ссылка повторно → 409 DUPLICATE_SOURCE", async () => {
    const id = await createDraftProduct();
    const params = { params: Promise.resolve({ id: String(id) }) };

    const first = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/2" }),
      params,
    );
    expect(first.status).toBe(201);

    const second = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/2" }),
      params,
    );

    expect(second.status).toBe(409);
    await expect(second.json()).resolves.toMatchObject({
      error: { code: "DUPLICATE_SOURCE" },
    });
  });

  it("больше 8 ссылок → 400", async () => {
    const id = await createDraftProduct();
    for (let index = 0; index < 8; index += 1) {
      await db.productSource.create({
        data: {
          productId: id,
          source: "youloveit",
          url: `https://youloveit.com/dolls/${index}`,
        },
      });
    }

    const response = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/extra" }),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
    expect(await db.productSource.count({ where: { productId: id } })).toBe(8);
  });

  it("строка импорта не входит в лимит: 7 админских ссылок + импортная → 8-я добавляется", async () => {
    const sourceUrl = "https://www.amazon.com/dp/B0TBT12";
    const id = await createDraftProduct({ sourceUrl });
    for (let index = 0; index < 7; index += 1) {
      await db.productSource.create({
        data: {
          productId: id,
          source: "youloveit",
          url: `https://youloveit.com/dolls/${index}`,
        },
      });
    }

    const response = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/eighth" }),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(201);
    const rows = await db.productSource.findMany({ where: { productId: id } });
    expect(rows).toHaveLength(9);
    expect(rows.filter((row) => row.url === sourceUrl)).toHaveLength(1);
  });

  it("8 админских ссылок + строка импорта → 9-я админская ссылка не добавляется", async () => {
    const sourceUrl = "https://www.amazon.com/dp/B0TBT13";
    const id = await createDraftProduct({ sourceUrl });
    for (let index = 0; index < 8; index += 1) {
      await db.productSource.create({
        data: {
          productId: id,
          source: "youloveit",
          url: `https://youloveit.com/dolls/${index}`,
        },
      });
    }

    const response = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/extra" }),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
    const rows = await db.productSource.findMany({ where: { productId: id } });
    expect(rows).toHaveLength(9);
    expect(rows.filter((row) => row.url === sourceUrl)).toHaveLength(1);
  });

  it("вариант перевода не входит в лимит: 7 админских ссылок + перевод → 8-я добавляется", async () => {
    const id = await createDraftProduct();
    for (let index = 0; index < 7; index += 1) {
      await db.productSource.create({
        data: {
          productId: id,
          source: "youloveit",
          url: `https://youloveit.com/dolls/${index}`,
        },
      });
    }
    await db.productSource.create({
      data: { productId: id, source: "translation", url: "" },
    });

    const response = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/eighth" }),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(201);
    const rows = await db.productSource.findMany({ where: { productId: id } });
    expect(rows).toHaveLength(9);
    expect(rows.filter((row) => row.source === "translation")).toHaveLength(1);
  });

  it("8 админских ссылок + вариант перевода → 9-я админская ссылка не добавляется", async () => {
    const id = await createDraftProduct();
    for (let index = 0; index < 8; index += 1) {
      await db.productSource.create({
        data: {
          productId: id,
          source: "youloveit",
          url: `https://youloveit.com/dolls/${index}`,
        },
      });
    }
    await db.productSource.create({
      data: { productId: id, source: "translation", url: "" },
    });

    const response = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/extra" }),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
    const rows = await db.productSource.findMany({ where: { productId: id } });
    expect(rows).toHaveLength(9);
    expect(rows.filter((row) => row.source === "translation")).toHaveLength(1);
  });

  it("гонка за строку импорта не ломает добавление", async () => {
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TBT14",
    });
    vi.spyOn(db.productSource, "upsert").mockRejectedValueOnce({ code: "P2002" });

    await expect(ensureImportSourceRow(id)).resolves.toBeUndefined();
  });

  it("ошибка не P2002 пробрасывается", async () => {
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TBT15",
    });
    vi.spyOn(db.productSource, "upsert").mockRejectedValueOnce({ code: "P2034" });

    await expect(ensureImportSourceRow(id)).rejects.toMatchObject({
      code: "P2034",
    });
  });

  it("гонка на уровне маршрута: P2002 не превращается в 500", async () => {
    const sourceUrl = "https://www.amazon.com/dp/B0TBT16";
    const linkUrl = "https://youloveit.com/dolls/race";
    const id = await createDraftProduct({ sourceUrl });
    // Строку импорта создал параллельный запрос — наш upsert получает P2002.
    await db.productSource.create({
      data: { productId: id, source: "amazon", url: sourceUrl },
    });
    vi.spyOn(db.productSource, "upsert").mockRejectedValueOnce({ code: "P2002" });

    const response = await addSource(addRequest(String(id), { url: linkUrl }), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      source: { url: linkUrl, status: "pending" },
    });
    const rows = await db.productSource.findMany({ where: { productId: id } });
    expect(rows).toHaveLength(2);
    expect(rows.filter((row) => row.url === sourceUrl)).toHaveLength(1);
    expect(rows.filter((row) => row.url === linkUrl)).toHaveLength(1);
  });

  it("обе системные строки вместе: 7 админских ссылок + импорт + перевод → 8-я добавляется", async () => {
    const sourceUrl = "https://www.amazon.com/dp/B0TBT17";
    const id = await createDraftProduct({ sourceUrl });
    for (let index = 0; index < 7; index += 1) {
      await db.productSource.create({
        data: {
          productId: id,
          source: "youloveit",
          url: `https://youloveit.com/dolls/${index}`,
        },
      });
    }
    await db.productSource.create({
      data: { productId: id, source: "amazon", url: sourceUrl },
    });
    await db.productSource.create({
      data: { productId: id, source: "translation", url: "" },
    });

    const response = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/eighth" }),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(201);
    const rows = await db.productSource.findMany({ where: { productId: id } });
    expect(rows).toHaveLength(10);
    expect(rows.filter((row) => row.url === sourceUrl)).toHaveLength(1);
    expect(rows.filter((row) => row.source === "translation")).toHaveLength(1);
  });

  it("повторное добавление ссылки не плодит строку импорта", async () => {
    const id = await createDraftProduct({
      sourceUrl: "https://www.amazon.com/dp/B0TBT10",
    });
    const params = { params: Promise.resolve({ id: String(id) }) };

    const first = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/5" }),
      params,
    );
    expect(first.status).toBe(201);

    const second = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/5" }),
      params,
    );

    expect(second.status).toBe(409);
    expect(await db.productSource.count({ where: { productId: id } })).toBe(2);
  });

  it("ссылка импорта создаётся лениво и удалить её нельзя", async () => {
    const sourceUrl = "https://www.amazon.com/dp/B0TBT9";
    const id = await createDraftProduct({ sourceUrl });

    const response = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/42" }),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(201);

    const rows = await db.productSource.findMany({ where: { productId: id } });
    expect(rows).toHaveLength(2);
    const importRow = rows.find((row) => row.url === sourceUrl);
    expect(importRow).toMatchObject({
      source: "amazon",
      status: "pending",
      fetchedAt: null,
    });

    const deletion = await deleteSource(
      deleteRequest(String(id), String(importRow!.id)),
      { params: Promise.resolve({ id: String(id), sourceId: String(importRow!.id) }) },
    );

    expect(deletion.status).toBe(400);
    await expect(deletion.json()).resolves.toMatchObject({
      error: { code: "FORBIDDEN_SOURCE" },
    });
  });

  it("ссылка импорта удаляется → 400 FORBIDDEN_SOURCE", async () => {
    const sourceUrl = "https://youloveit.com/dolls/import";
    const id = await createDraftProduct({ sourceUrl });
    const row = await db.productSource.create({
      data: { productId: id, source: "youloveit", url: sourceUrl },
    });

    const response = await deleteSource(deleteRequest(String(id), String(row.id)), {
      params: Promise.resolve({ id: String(id), sourceId: String(row.id) }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "FORBIDDEN_SOURCE" },
    });
    expect(await db.productSource.findUnique({ where: { id: row.id } })).not.toBeNull();
  });

  it("вариант перевода удалить нельзя → 400 FORBIDDEN_SOURCE", async () => {
    const id = await createDraftProduct();
    const row = await db.productSource.create({
      data: { productId: id, source: "translation", url: "" },
    });

    const response = await deleteSource(deleteRequest(String(id), String(row.id)), {
      params: Promise.resolve({ id: String(id), sourceId: String(row.id) }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "FORBIDDEN_SOURCE" },
    });
    expect(await db.productSource.findUnique({ where: { id: row.id } })).not.toBeNull();
  });

  it("обычная ссылка удаляется → 200, строки в БД нет", async () => {
    const id = await createDraftProduct();
    const added = await addSource(
      addRequest(String(id), { url: "https://youloveit.com/dolls/3" }),
      { params: Promise.resolve({ id: String(id) }) },
    );
    const body = (await added.json()) as { source: { id: number } };

    const response = await deleteSource(
      deleteRequest(String(id), String(body.source.id)),
      { params: Promise.resolve({ id: String(id), sourceId: String(body.source.id) }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true });
    expect(await db.productSource.findUnique({ where: { id: body.source.id } })).toBeNull();
  });

  it("удаление несуществующей строки → 404", async () => {
    const id = await createDraftProduct();

    const response = await deleteSource(deleteRequest(String(id), "999999999"), {
      params: Promise.resolve({ id: String(id), sourceId: "999999999" }),
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "NOT_FOUND" },
    });
  });

  it("удаление строки чужого товара → 404", async () => {
    const ownId = await createDraftProduct();
    const otherId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId: ownId,
        source: "youloveit",
        url: "https://youloveit.com/dolls/own",
      },
    });

    const response = await deleteSource(deleteRequest(String(otherId), String(row.id)), {
      params: Promise.resolve({ id: String(otherId), sourceId: String(row.id) }),
    });

    expect(response.status).toBe(404);
    expect(await db.productSource.findUnique({ where: { id: row.id } })).not.toBeNull();
  });
});

/**
 * Сбор одного источника: сайт просит importer'а собрать ссылку, сохраняет
 * вариант в строке ProductSource, добавляет новые фото в галерею и применяет
 * лучший вариант имени/описания по приоритету источников.
 */
describe("сбор источника", () => {
  const originalImporterUrl = process.env.IMPORTER_URL;
  let fake: FakeImporter | null = null;

  afterEach(async () => {
    vi.restoreAllMocks();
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

  function assembleRequest(
    id: string,
    body: unknown,
    headers: Record<string, string> = {},
  ): NextRequest {
    return new NextRequest(`${ORIGIN}/api/products/${id}/sources/assemble`, {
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

  /** Ответ importer'а: успешный сбор одной ссылки. */
  function collectedOk(
    overrides: Record<string, unknown> = {},
  ): { source: Record<string, unknown> } {
    return {
      source: {
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "ok",
        name: "Кукла Barbie Atelier",
        description: "T",
        photos: [],
        ...overrides,
      },
    };
  }

  it("без админской cookie → 401", async () => {
    await startFake();
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: { productId, source: "amazon", url: "https://www.amazon.com/dp/B0TBT1" },
    });

    const response = await assembleSource(
      new NextRequest(`${ORIGIN}/api/products/${productId}/sources/assemble`, {
        method: "POST",
        headers: { "content-type": "application/json", ...ORIGIN_HEADERS },
        body: JSON.stringify({ sourceId: row.id }),
      }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(401);
  });

  it("несуществующая строка → 404", async () => {
    await startFake();
    const productId = await createDraftProduct();

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: 999999999 }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "NOT_FOUND" },
    });
  });

  it("несуществующий товар → 404", async () => {
    await startFake();

    const response = await assembleSource(
      assembleRequest("999999999", { sourceId: 1 }),
      { params: Promise.resolve({ id: "999999999" }) },
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "NOT_FOUND" },
    });
  });

  it("нечисловой id товара → 400", async () => {
    await startFake();

    const response = await assembleSource(
      assembleRequest("abc", { sourceId: 1 }),
      { params: Promise.resolve({ id: "abc" }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("строка чужого товара → 404", async () => {
    await startFake();
    const ownId = await createDraftProduct();
    const otherId = await createDraftProduct();
    const row = await db.productSource.create({
      data: { productId: ownId, source: "amazon", url: "https://www.amazon.com/dp/B0TBT1" },
    });

    const response = await assembleSource(
      assembleRequest(String(otherId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(otherId) }) },
    );

    expect(response.status).toBe(404);
    expect(await db.productSource.findUnique({ where: { id: row.id } })).not.toBeNull();
  });

  it("мусор в теле → 400 INVALID_BODY", async () => {
    await startFake();
    const productId = await createDraftProduct();

    const response = await assembleSource(
      new NextRequest(`${ORIGIN}/api/products/${productId}/sources/assemble`, {
        method: "POST",
        headers: {
          cookie: ADMIN_COOKIE_HEADER,
          "content-type": "application/json",
          ...ORIGIN_HEADERS,
        },
        body: "не json",
      }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "INVALID_BODY" },
    });
  });

  it("sourceId не положительное целое → 400", async () => {
    await startFake();
    const productId = await createDraftProduct();

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: "abc" }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  });

  it("вариант перевода не собирается → 400, importer не вызывается", async () => {
    const importer = await startFake();
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "translation",
        url: "",
        status: "ok",
        name: "Кукла Barbie",
        description: "T",
        fetchedAt: new Date("2020-01-01T00:00:00.000Z"),
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
    // Importer не дёргали: у варианта перевода нет ссылки для сборки.
    expect(
      importer.getCalls().filter((call) => call.path === "/api/sources/collect"),
    ).toHaveLength(0);
    const unchanged = await db.productSource.findUnique({ where: { id: row.id } });
    expect(unchanged).toMatchObject({
      source: "translation",
      url: "",
      status: "ok",
      name: "Кукла Barbie",
      description: "T",
    });
  });

  it("сбор сохраняет вариант и применяет лучший текст", async () => {
    const importer = await startFake();
    importer.setCollectResult(
      collectedOk({
        source: "toybytoy",
        url: "https://www.toybytoy.com/doll/1",
        name: "T-name",
        description: "T",
      }),
    );
    const productId = await createDraftProduct({ name: "Черновик товара", description: "" });
    await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "ok",
        name: "A-name",
        description: "A",
      },
    });
    const toybytoy = await db.productSource.create({
      data: {
        productId,
        source: "toybytoy",
        url: "https://www.toybytoy.com/doll/1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: toybytoy.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      source: {
        id: toybytoy.id,
        status: "ok",
        name: "T-name",
        description: "T",
      },
      applied: { name: "T-name", description: "T" },
      photos: { added: 0, skipped: 0 },
    });

    // Сайт просит importer'а собрать именно ту строку, которую админ добавил.
    const collectCall = importer
      .getCalls()
      .find((call) => call.path === "/api/sources/collect");
    expect(collectCall).toBeDefined();
    expect(JSON.parse(collectCall!.body)).toEqual({
      url: "https://www.toybytoy.com/doll/1",
      productId,
    });

    const row = await db.productSource.findUnique({ where: { id: toybytoy.id } });
    expect(row?.status).toBe("ok");
    expect(row?.description).toBe("T");
    expect(row?.fetchedAt).not.toBeNull();

    const product = await db.product.findUnique({ where: { id: productId } });
    expect(product?.description).toBe("T");
    expect(product?.name).toBe("T-name");
  });

  it("линейка: дополнительные варианты - отдельные строки с URL-якорем, галерея - только первый", async () => {
    const importer = await startFake();
    const productId = await createDraftProduct({ name: "Черновик", description: "" });
    const row = await db.productSource.create({
      data: {
        productId,
        source: "youloveit",
        url: "https://www.youloveit.com/dolls/x.html",
        status: "pending",
      },
    });
    const pageUrl = "https://www.youloveit.com/dolls/x.html";
    const heMan = sourcePhoto("he-man");
    const teela = sourcePhoto("teela");
    importer.setCollectResult({
      source: {
        source: "youloveit",
        url: pageUrl,
        status: "ok",
        name: "He-Man",
        description: "Первый",
        photos: [heMan],
        variants: [
          { source: "youloveit", url: pageUrl, status: "ok", name: "He-Man", description: "Первый", photos: [heMan] },
          { source: "youloveit", url: pageUrl, status: "ok", name: "Teela", description: "Второй", photos: [teela] },
        ],
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    const rows = await db.productSource.findMany({
      where: { productId },
      orderBy: { id: "asc" },
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: row.id, name: "He-Man" });
    expect(rows[1]).toMatchObject({ name: "Teela", status: "ok" });
    expect(rows[1].url.startsWith(pageUrl + "#")).toBe(true);
    // Строка хранит собственный материал источника, а не галерею товара
    expect(JSON.parse(rows[0].photos) as unknown[]).toHaveLength(1);
    expect(JSON.parse(rows[1].photos) as unknown[]).toHaveLength(1);

    // Галерея пополнилась только фото первого варианта
    const gallery = await db.productImage.findMany({ where: { productId } });
    expect(gallery).toHaveLength(1);
  });

  it("сбор не меняет цену, бренд, характеристики, статус и ссылку импорта", async () => {
    const importer = await startFake();
    importer.setCollectResult(
      collectedOk({ name: "Новое имя", description: "Новое описание" }),
    );
    const sourceUrl = "https://www.amazon.com/dp/B0TBT20";
    const productId = await createDraftProduct({
      price: 1234,
      brand: "Barbie",
      specs: JSON.stringify({ character: "Барби" }),
      status: "published",
      sourceUrl,
    });
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: sourceUrl,
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);

    const product = await db.product.findUnique({ where: { id: productId } });
    expect(product).toMatchObject({
      price: 1234,
      brand: "Barbie",
      specs: JSON.stringify({ character: "Барби" }),
      status: "published",
      sourceUrl,
      name: "Новое имя",
      description: "Новое описание",
    });
  });

  it("ошибка источника не стирает прежний вариант", async () => {
    const importer = await startFake();
    importer.setCollectResult({
      source: {
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "error",
        error: "страница не найдена",
        photos: [],
      },
    });
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "ok",
        name: "Прежнее имя",
        description: "Прежний текст",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      source: { status: "error", error: "страница не найдена", description: "Прежний текст" },
      applied: { name: null, description: null },
      photos: { added: 0, skipped: 0 },
    });

    const updated = await db.productSource.findUnique({ where: { id: row.id } });
    expect(updated?.status).toBe("error");
    expect(updated?.error).toBe("страница не найдена");
    expect(updated?.description).toBe("Прежний текст");
    expect(updated?.name).toBe("Прежнее имя");
  });

  it("длинное сообщение ошибки обрезается", async () => {
    const importer = await startFake();
    importer.setCollectResult({
      source: {
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "error",
        error: "я".repeat(1000),
        photos: [],
      },
    });
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);

    const updated = await db.productSource.findUnique({ where: { id: row.id } });
    expect(updated?.error?.length).toBe(500);
  });

  it("текст ошибки не разрывает многобайтовый символ", async () => {
    const importer = await startFake();
    importer.setCollectResult({
      source: {
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "error",
        // Эмодзи занимает два code unit: срез по 500 не должен разорвать пару.
        error: `${"a".repeat(499)}😀${"b".repeat(100)}`,
        photos: [],
      },
    });
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);

    const stored = (await db.productSource.findUnique({ where: { id: row.id } }))?.error ?? "";
    expect(stored.length).toBeLessThanOrEqual(500);
    // Ни одного «одинокого» high-surrogate: символ либо цел, либо отброшен.
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(stored)).toBe(false);
  });

  it("импортёр недоступен → 502, вариант не тронут", async () => {
    const importer = await startFake();
    importer.setCollectResult(
      { error: { code: "INTERNAL_ERROR", message: "Сервис упал" } },
      { status: 500 },
    );
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "IMPORTER_BAD_GATEWAY" },
    });

    const unchanged = await db.productSource.findUnique({ where: { id: row.id } });
    expect(unchanged?.status).toBe("pending");
    expect(unchanged?.fetchedAt).toBeNull();
    expect(unchanged?.name).toBeNull();
  });

  it("невалидный ответ importer'а → 502, вариант не тронут", async () => {
    const importer = await startFake();
    importer.setCollectResult({ source: { status: "unknown" } });
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "IMPORTER_BAD_GATEWAY" },
    });

    const unchanged = await db.productSource.findUnique({ where: { id: row.id } });
    expect(unchanged?.status).toBe("pending");
    expect(unchanged?.fetchedAt).toBeNull();
  });

  it("повторный сбор не дублирует фото", async () => {
    const importer = await startFake();
    const photo = sourcePhoto("abc");
    importer.setCollectResult(collectedOk({ photos: [photo] }));
    const productId = await createDraftProduct({ image: photo.url });
    await db.productImage.create({
      data: {
        productId,
        url: photo.url,
        sha256: photo.sha256,
        sortOrder: 0,
        isMain: true,
      },
    });
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      photos: { added: 0, skipped: 1 },
    });
    expect(await db.productImage.count({ where: { productId } })).toBe(1);
  });

  it("повторный сбор не дублирует фото по URL", async () => {
    const importer = await startFake();
    const photo = sourcePhoto("dup");
    importer.setCollectResult(collectedOk({ photos: [photo] }));
    const productId = await createDraftProduct({ image: photo.url });
    // У прежней записи другой sha256 — дедуп спасает только URL.
    await db.productImage.create({
      data: {
        productId,
        url: photo.url,
        sha256: photoHash("other"),
        sortOrder: 0,
        isMain: true,
      },
    });
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      // Фото отброшено дедупом по чужому URL — в галереи его нет, поэтому и
      // в JSON варианта оно не попадает.
      photos: { added: 0, skipped: 1 },
    });
    expect(await db.productImage.count({ where: { productId } })).toBe(1);
  });

  it("фото с чужим URL в галерею не попадает", async () => {
    const importer = await startFake();
    importer.setCollectResult(
      collectedOk({
        photos: [
          {
            url: "https://cdn.example.com/x.webp",
            sha256: photoHash("cdn"),
            sourceUrl: "https://img/1.jpg",
          },
        ],
      }),
    );
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      // Чужой URL не попадает никуда: ни в галерею, ни в JSON варианта.
      photos: { added: 0, skipped: 1 },
    });
    expect(await db.productImage.count({ where: { productId } })).toBe(0);
    const product = await db.product.findUnique({ where: { id: productId } });
    expect(product?.image).toBe("");
  });

  it("отклонённые фото логируются одной строкой на запрос", async () => {
    const importer = await startFake();
    importer.setCollectResult(
      collectedOk({
        photos: [
          {
            url: "https://cdn.example.com/1.webp",
            sha256: photoHash("one"),
            sourceUrl: "https://img/1.jpg",
          },
          {
            url: "https://cdn.example.com/2.webp",
            sha256: photoHash("two"),
            sourceUrl: "https://img/2.jpg",
          },
        ],
      }),
    );
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain("отклонено фото: 2");
  });

  it("фото без sha256 отбрасываются, остальные добавляются", async () => {
    const importer = await startFake();
    const good = sourcePhoto("good");
    importer.setCollectResult(
      collectedOk({
        photos: [
          { url: "/images/uploads/broken.webp", sourceUrl: "https://img/1.jpg" },
          good,
        ],
      }),
    );
    const productId = await createDraftProduct({ image: good.url });
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      photos: { added: 1, skipped: 1 },
    });
    const images = await db.productImage.findMany({ where: { productId } });
    expect(images).toHaveLength(1);
    expect(images[0].url).toBe(good.url);
  });

  it("фото добавляются в конец, главное фото не меняется", async () => {
    const importer = await startFake();
    const photo = sourcePhoto("new");
    importer.setCollectResult(collectedOk({ photos: [photo] }));
    const productId = await createDraftProduct({ image: "/images/uploads/main.webp" });
    await db.productImage.create({
      data: {
        productId,
        url: "/images/uploads/main.webp",
        sha256: photoHash("main"),
        sortOrder: 0,
        isMain: true,
      },
    });
    await db.productImage.create({
      data: {
        productId,
        url: "/images/uploads/second.webp",
        sha256: photoHash("second"),
        sortOrder: 1,
        isMain: false,
      },
    });
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      photos: { added: 1, skipped: 0 },
    });

    const images = await db.productImage.findMany({
      where: { productId },
      orderBy: { sortOrder: "asc" },
    });
    expect(images).toHaveLength(3);
    expect(images[2]).toMatchObject({
      url: photo.url,
      sha256: photo.sha256,
      sourceUrl: photo.sourceUrl,
      sortOrder: 2,
      isMain: false,
    });

    const product = await db.product.findUnique({ where: { id: productId } });
    expect(product?.image).toBe("/images/uploads/main.webp");
  });

  it("у товара без главного фото первое новое фото становится главным", async () => {
    const importer = await startFake();
    const photo = sourcePhoto("first");
    importer.setCollectResult(collectedOk({ photos: [photo] }));
    const productId = await createDraftProduct({ image: "" });
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      photos: { added: 1, skipped: 0 },
    });

    const images = await db.productImage.findMany({ where: { productId } });
    expect(images).toHaveLength(1);
    expect(images[0].isMain).toBe(true);

    const product = await db.product.findUnique({ where: { id: productId } });
    expect(product?.image).toBe(photo.url);
  });

  it("описание длиннее 2000 обрезается по абзацу", async () => {
    const importer = await startFake();
    const first = "a".repeat(900);
    const second = "b".repeat(900);
    const third = "c".repeat(900);
    importer.setCollectResult(
      collectedOk({ description: `${first}\n\n${second}\n\n${third}` }),
    );
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);

    const updated = await db.productSource.findUnique({ where: { id: row.id } });
    expect(updated?.description?.length).toBeLessThanOrEqual(2000);
    expect(updated?.description).toBe(`${first}\n\n${second}`);

    const product = await db.product.findUnique({ where: { id: productId } });
    expect(product?.description?.length).toBeLessThanOrEqual(2000);
    expect(product?.description).toBe(`${first}\n\n${second}`);
  });

  it("лимит галереи — 12", async () => {
    const importer = await startFake();
    const photo = sourcePhoto("over-limit");
    importer.setCollectResult(collectedOk({ photos: [photo] }));
    const productId = await createDraftProduct({ image: "/images/uploads/0.webp" });
    for (let index = 0; index < 12; index += 1) {
      const gallery = sourcePhoto(`gallery-${index}`);
      await db.productImage.create({
        data: {
          productId,
          url: gallery.url,
          sha256: gallery.sha256,
          sortOrder: index,
          isMain: index === 0,
        },
      });
    }
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      // Фото сверх лимита осталось в хранилище importer'а: в галерею не
      // попало и в JSON варианта не пишется — но админ видит его в skipped.
      photos: { added: 0, skipped: 1 },
    });
    expect(await db.productImage.count({ where: { productId } })).toBe(12);
  });

  it("фото с некорректным sha256 не попадает ни в галерею, ни в вариант", async () => {
    const importer = await startFake();
    const valid = sourcePhoto("valid");
    importer.setCollectResult(
      collectedOk({
        photos: [
          {
            url: "/images/uploads/../../x.webp",
            sha256: "../../x",
            sourceUrl: "https://img/1.jpg",
          },
          { url: "/images/uploads/empty.webp", sha256: "", sourceUrl: "https://img/2.jpg" },
          {
            url: "/images/uploads/nothex.webp",
            sha256: "zz".repeat(32),
            sourceUrl: "https://img/3.jpg",
          },
          valid,
        ],
      }),
    );
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      source: { photos: [valid] },
      photos: { added: 1, skipped: 3 },
    });
    const images = await db.productImage.findMany({ where: { productId } });
    expect(images).toHaveLength(1);
    expect(images[0].url).toBe(valid.url);
  });

  it("два параллельных сбора не создают две строки галереи", async () => {
    const importer = await startFake();
    const photo = sourcePhoto("parallel");
    importer.setCollectResult(collectedOk({ photos: [photo] }));
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });
    const params = { params: Promise.resolve({ id: String(productId) }) };

    const [first, second] = await Promise.all([
      assembleSource(assembleRequest(String(productId), { sourceId: row.id }), params),
      assembleSource(assembleRequest(String(productId), { sourceId: row.id }), params),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const images = await db.productImage.findMany({ where: { productId } });
    expect(images).toHaveLength(1);
    expect(images[0].url).toBe(photo.url);
  });

  it("внутри источника применяется вариант с меньшим id", async () => {
    const importer = await startFake();
    importer.setCollectResult(collectedOk({ name: "Второй", description: "D2" }));
    const productId = await createDraftProduct({ name: "Черновик товара", description: "" });
    // Ссылки одного источника идут в порядке id: первая ссылка — первый по
    // приоритету (спека §4).
    const first = await db.productSource.create({
      data: {
        productId,
        source: "youloveit",
        url: "https://youloveit.com/dolls/z",
        status: "ok",
        name: "Первый",
        description: "D1",
      },
    });
    const second = await db.productSource.create({
      data: {
        productId,
        source: "youloveit",
        url: "https://youloveit.com/dolls/a",
        status: "pending",
      },
    });
    expect(first.id).toBeLessThan(second.id);
    const findMany = vi.spyOn(db.productSource, "findMany");

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: second.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      applied: { name: "Первый", description: "D1" },
    });
    // Порядок строк задаёт сервер: БД сама его не гарантирует.
    const call = findMany.mock.calls.find(
      ([args]) =>
        (args?.where as { productId?: number } | undefined)?.productId ===
        productId,
    );
    expect(call?.[0]).toMatchObject({ orderBy: { id: "asc" } });
    const product = await db.product.findUnique({ where: { id: productId } });
    expect(product?.name).toBe("Первый");
  });

  it("имя варианта обрезается без разрыва суррогатной пары", async () => {
    const importer = await startFake();
    // Эмодзи занимает два code unit: срез по 200 не должен разорвать пару.
    importer.setCollectResult(collectedOk({ name: `${"a".repeat(199)}😀`, description: "D" }));
    const productId = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId,
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
        status: "pending",
      },
    });

    const response = await assembleSource(
      assembleRequest(String(productId), { sourceId: row.id }),
      { params: Promise.resolve({ id: String(productId) }) },
    );

    expect(response.status).toBe(200);

    const stored = (await db.productSource.findUnique({ where: { id: row.id } }))?.name ?? "";
    expect(stored.length).toBeLessThanOrEqual(200);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(stored)).toBe(false);
  });
});

/**
 * Варианты источников в ответе карточки: их видит только админка.
 * Публичная витрина о вариантах не знает — ключа `sources` в ответе нет.
 */
describe("варианты источников в карточке", () => {
  function productRequest(
    id: string,
    query = "",
    admin = false,
  ): NextRequest {
    return new NextRequest(`${ORIGIN}/api/products/${id}${query}`, {
      headers: {
        ...ORIGIN_HEADERS,
        ...(admin ? { cookie: ADMIN_COOKIE_HEADER } : {}),
      },
    });
  }

  it("админ видит варианты источников", async () => {
    const id = await createDraftProduct();
    const row = await db.productSource.create({
      data: {
        productId: id,
        source: "youloveit",
        url: "https://youloveit.com/dolls/1",
        status: "ok",
        name: "Кукла Barbie",
        description: "Описание из источника",
        photos: JSON.stringify([
          {
            url: `/images/uploads/${photoHash("a")}.webp`,
            sha256: photoHash("a"),
            sourceUrl: "https://img/1.jpg",
          },
        ]),
      },
    });

    const response = await getProduct(
      productRequest(String(id), "?includeDrafts=1", true),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      sources: Array<{ id: number; photos: unknown }>;
    };
    expect(body.sources).toHaveLength(1);
    expect(body.sources[0]).toMatchObject({
      id: row.id,
      source: "youloveit",
      url: "https://youloveit.com/dolls/1",
      status: "ok",
      name: "Кукла Barbie",
      description: "Описание из источника",
      photos: [
        {
          url: `/images/uploads/${photoHash("a")}.webp`,
          sha256: photoHash("a"),
          sourceUrl: "https://img/1.jpg",
        },
      ],
    });
  });

  it("публичный GET не раскрывает варианты", async () => {
    const id = await createDraftProduct({ status: "published" });
    await db.productSource.create({
      data: {
        productId: id,
        source: "youloveit",
        url: "https://youloveit.com/dolls/2",
      },
    });

    const response = await getProduct(productRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).not.toHaveProperty("sources");
  });

  it("админ видит варианты и при непустой галерее", async () => {
    const id = await createDraftProduct();
    await db.productImage.create({
      data: {
        productId: id,
        url: "/images/uploads/gallery.webp",
        sha256: "gallery",
        sortOrder: 0,
        isMain: true,
      },
    });
    await db.productSource.create({
      data: {
        productId: id,
        source: "toybytoy",
        url: "https://www.toybytoy.com/doll/1",
      },
    });

    const response = await getProduct(
      productRequest(String(id), "?includeDrafts=1", true),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      sources: Array<{ source: string }>;
      images: unknown[];
    };
    expect(body.sources).toHaveLength(1);
    expect(body.sources[0].source).toBe("toybytoy");
    expect(body.images).toHaveLength(1);
  });

  it("админ видит пустой список вариантов", async () => {
    const id = await createDraftProduct();

    const response = await getProduct(
      productRequest(String(id), "?includeDrafts=1", true),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { sources: unknown[] };
    expect(body.sources).toEqual([]);
  });

  it("админский GET создаёт строку ссылки импорта", async () => {
    const sourceUrl = "https://www.amazon.com/dp/B0TBT30";
    const id = await createDraftProduct({ sourceUrl });

    const response = await getProduct(
      productRequest(String(id), "?includeDrafts=1", true),
      { params: Promise.resolve({ id: String(id) }) },
    );

    expect(response.status).toBe(200);
    const rows = await db.productSource.findMany({ where: { productId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "amazon",
      url: sourceUrl,
      status: "pending",
      fetchedAt: null,
    });
  });

  it("публичный GET не создаёт строку ссылки импорта", async () => {
    const sourceUrl = "https://www.amazon.com/dp/B0TBT31";
    const id = await createDraftProduct({ sourceUrl, status: "published" });

    const response = await getProduct(productRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(200);
    expect(await db.productSource.count({ where: { productId: id } })).toBe(0);
  });
});

/**
 * Расхождения UI внутри блока источников: подпись варианта и текст ошибки
 * API (сервер отдаёт и { error: { code, message } }, и { error: "строка" }).
 */
describe("подписи и ошибки в блоке источников", () => {
  it("вариант перевода подписан «Перевод», без «· перевод»", () => {
    expect(sourceVariantLabel({ source: "translation", url: "" })).toBe("Перевод");
  });

  it("вариант источника подписан человеческим именем", () => {
    expect(
      sourceVariantLabel({
        source: "amazon",
        url: "https://www.amazon.com/dp/B0TBT1",
      }),
    ).toBe("Amazon · https://www.amazon.com/dp/B0TBT1");
    expect(sourceNameLabel("translation")).toBe("Перевод");
  });

  it("текст ошибки: строка из requireAdmin", async () => {
    const response = new Response(
      JSON.stringify({ error: "Требуется авторизация администратора" }),
      { status: 401 },
    );

    expect(await apiErrorMessage(response)).toBe(
      "Требуется авторизация администратора",
    );
  });

  it("текст ошибки: объект с кодом и сообщением", async () => {
    const response = new Response(
      JSON.stringify({
        error: { code: "FORBIDDEN_SOURCE", message: "Ссылку удалить нельзя" },
      }),
      { status: 400 },
    );

    expect(await apiErrorMessage(response)).toBe("Ссылку удалить нельзя");
  });

  it("текст ошибки: нераспознанный ответ", async () => {
    const response = new Response("{}", { status: 500 });

    expect(await apiErrorMessage(response)).toBe("Неизвестная ошибка");
  });
});
