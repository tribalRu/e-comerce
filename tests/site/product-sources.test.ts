import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  detectProductSource,
  pickVariant,
  SOURCE_PRIORITY,
  truncateToParagraphs,
  type ProductSourceInfo,
} from "@/lib/product-sources";
import { createDraftProduct } from "./helpers/db-helpers";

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
