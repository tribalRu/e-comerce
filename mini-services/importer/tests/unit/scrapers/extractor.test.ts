import { describe, expect, it } from "vitest";
import {
  asRecord,
  buildDescription,
  parseExtractorBody,
  pickArray,
  pickInteger,
  pickString,
  stringArray,
  validateNormalizedItem,
} from "../../../src/lib/scrapers/extractor";
import { InvalidScrapedDataError } from "../../../src/lib/scrapers/base";

/** Общие помощники разбора JSON-ответов встроенных экстракторов Crawlbase. */

describe("parseExtractorBody", () => {
  it("разбирает «плоский» JSON-ответ (как в документации провайдера)", () => {
    const payload = parseExtractorBody('{"name":"Toy"}', "amazon");

    expect(payload.envelope).toEqual({ name: "Toy" });
    expect(payload.body).toEqual({ name: "Toy" });
  });

  it("разбирает «конверт» провайдера: данные лежат в body", () => {
    const payload = parseExtractorBody(
      JSON.stringify({
        original_status: 200,
        pc_status: 200,
        cb_status: 200,
        url: "https://www.amazon.com/dp/B0CHX2XFLN",
        domain_complexity: "moderate",
        body: { name: "Toy", mainImage: "https://cdn/1.jpg" },
      }),
      "amazon",
    );

    expect(payload.envelope.cb_status).toBe(200);
    expect(payload.envelope.original_status).toBe(200);
    expect(payload.body.name).toBe("Toy");
    expect(payload.body.mainImage).toBe("https://cdn/1.jpg");
  });

  it("пустое тело — InvalidScrapedDataError", () => {
    expect(() => parseExtractorBody("", "amazon")).toThrow(InvalidScrapedDataError);
    expect(() => parseExtractorBody("   ", "amazon")).toThrow(InvalidScrapedDataError);
  });

  it("не-JSON — InvalidScrapedDataError", () => {
    expect(() => parseExtractorBody("<html>", "amazon")).toThrow(
      InvalidScrapedDataError,
    );
  });

  it("JSON-массив или скаляр — InvalidScrapedDataError", () => {
    expect(() => parseExtractorBody("[]", "amazon")).toThrow(InvalidScrapedDataError);
    expect(() => parseExtractorBody("42", "amazon")).toThrow(InvalidScrapedDataError);
    expect(() => parseExtractorBody("null", "amazon")).toThrow(InvalidScrapedDataError);
  });
});

describe("asRecord", () => {
  it("объект остаётся объектом", () => {
    expect(asRecord({ a: 1 }, "amazon")).toEqual({ a: 1 });
  });

  it("не-объект — InvalidScrapedDataError", () => {
    expect(() => asRecord([], "amazon")).toThrow(InvalidScrapedDataError);
    expect(() => asRecord("x", "amazon")).toThrow(InvalidScrapedDataError);
    expect(() => asRecord(null, "amazon")).toThrow(InvalidScrapedDataError);
  });
});

describe("pickString / pickArray / pickInteger", () => {
  const record = {
    name: "Toy",
    empty: "   ",
    price: 49,
    images: ["a", "b"],
    other: { nested: true },
  };

  it("pickString берёт первый непустой вариант", () => {
    expect(pickString(record, ["name"])).toBe("Toy");
    expect(pickString(record, ["empty", "name"])).toBe("Toy");
    expect(pickString(record, ["missing"])).toBeUndefined();
  });

  it("pickArray берёт первый массив", () => {
    expect(pickArray(record, ["images"])).toEqual(["a", "b"]);
    expect(pickArray(record, ["missing"])).toEqual([]);
  });

  it("pickInteger понимает число и числовую строку", () => {
    expect(pickInteger(200)).toBe(200);
    expect(pickInteger("404")).toBe(404);
    expect(pickInteger("oops")).toBeUndefined();
    expect(pickInteger(null)).toBeUndefined();
  });
});

describe("stringArray", () => {
  it("оставляет только строки", () => {
    expect(stringArray(["a", 1, null, "b"])).toEqual(["a", "b"]);
  });

  it("не-массив — пустой список", () => {
    expect(stringArray("a")).toEqual([]);
    expect(stringArray(undefined)).toEqual([]);
  });
});

describe("buildDescription", () => {
  it("склеивает текст и список особенностей", () => {
    const description = buildDescription("Text", ["One", "Two"]);

    expect(description).toBe("Text\n\n• One\n• Two");
  });

  it("только список особенностей", () => {
    expect(buildDescription(undefined, ["One"])).toBe("• One");
  });

  it("пустые значения — undefined", () => {
    expect(buildDescription("", [])).toBeUndefined();
    expect(buildDescription(undefined, undefined)).toBeUndefined();
  });

  it("длинное описание обрезается до 20 000 символов", () => {
    const description = buildDescription("D".repeat(21_000), undefined);

    expect(description?.length).toBe(20_000);
    expect(description?.endsWith("…")).toBe(true);
  });
});

describe("validateNormalizedItem", () => {
  const valid = {
    name: "Toy",
    images: [],
    sourceUrl: "https://www.amazon.com/dp/B0CHX2XFLN",
    source: "amazon",
  };

  it("корректные данные проходят схему", () => {
    expect(validateNormalizedItem(valid, "amazon").name).toBe("Toy");
  });

  it("невалидные данные — InvalidScrapedDataError с описанием проблемы", () => {
    expect(() =>
      validateNormalizedItem({ ...valid, name: "" }, "amazon"),
    ).toThrow(InvalidScrapedDataError);
  });
});
