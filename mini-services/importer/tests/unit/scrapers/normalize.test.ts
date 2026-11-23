import { describe, expect, it } from "vitest";
import {
  cleanDescription,
  cleanText,
  collapseWhitespace,
  decodeEntities,
  normalizeImages,
  normalizeCurrency,
  parsePrice,
  toAbsoluteHttpUrl,
} from "../../../src/lib/scrapers/normalize";

describe("cleanText", () => {
  it("убирает теги, схлопывает пробелы, неразрывные пробелы", () => {
    expect(cleanText("  <p>  привет   \u00a0  мир  </p>")).toBe("привет мир");
  });
  it("non-string → undefined, пустой → undefined", () => {
    expect(cleanText(123)).toBeUndefined();
    expect(cleanText("   ")).toBeUndefined();
  });
});

describe("parsePrice", () => {
  it.each([
    ["$80.00", 80],
    ["$1,234.56", 1234.56],
    ["1.234,56", 1234.56],
    ["€19,95", 19.95],
    ["£10", 10],
    ["¥100", 100],
    ["₽3 999,99", 3999.99],
    ["80", 80],
    [12.5, 12.5],
    [-5, undefined],
    ["abc", undefined],
    ["", undefined],
    ["0", 0],
  ])("parsePrice(%s) = %s", (input, expected) => {
    expect(parsePrice(input)).toBe(expected);
  });
});

describe("normalizeCurrency", () => {
  it.each([
    ["$", "USD"],
    ["US$", "USD"],
    ["€", "EUR"],
    ["£", "GBP"],
    ["¥", "JPY"],
    ["₽", "RUB"],
    ["usd", "USD"],
    ["GPN", "GPN"],
    ["x", undefined],
    ["", undefined],
  ])("normalizeCurrency(%s) = %s", (input, expected) => {
    expect(normalizeCurrency(input)).toBe(expected);
  });
});

describe("toAbsoluteHttpUrl", () => {
  const base = "https://shop.mattel.com/products/x";
  it("абсолютный http(s) URL проходит", () => {
    expect(toAbsoluteHttpUrl("https://a.example/i.png", base)).toBe("https://a.example/i.png");
  });
  it("относительный и протокол-относительный", () => {
    expect(toAbsoluteHttpUrl("/img/1.jpg", base)).toBe("https://shop.mattel.com/img/1.jpg");
    expect(toAbsoluteHttpUrl("//cdn.example/1.jpg", base)).toBe("https://cdn.example/1.jpg");
  });
  it("javascript:, data:, ftp:, пустые — отбрасываются", () => {
    expect(toAbsoluteHttpUrl("javascript:alert(1)", base)).toBeUndefined();
    expect(toAbsoluteHttpUrl("data:image/png;base64,AAA", base)).toBeUndefined();
    expect(toAbsoluteHttpUrl("ftp://example.com/x", base)).toBeUndefined();
    expect(toAbsoluteHttpUrl("", base)).toBeUndefined();
  });
  it("сущности в URL декодируются", () => {
    expect(toAbsoluteHttpUrl("https://a.example/i.png?x=1&amp;y=2", base)).toBe("https://a.example/i.png?x=1&y=2");
  });
});

describe("normalizeImages", () => {
  const base = "https://shop.mattel.com/products/x";
  it("приводит к абсолютным, удаляет дубликаты по URL (http/https), сохраняет alt", () => {
    const result = normalizeImages(
      [
        { url: "/a.png", alt: "А" },
        "http://shop.mattel.com/a.png", // дубль по dedupeKey — отбросится
        { url: "/b.png", alt: "/b.png" }, // alt совпадает с URL — не ополучает alt
        { url: "/c.png" },
        "not-a-url",
        null,
      ],
      base,
    );
    expect(result.map((image) => image.url)).toEqual([
      "https://shop.mattel.com/a.png",
      "https://shop.mattel.com/b.png",
      "https://shop.mattel.com/c.png",
      "https://shop.mattel.com/products/not-a-url",
    ]);
    expect(result[0].alt).toBe("А");
    expect(result[1].alt).toBe("/b.png");
    expect(result[2].alt).toBeUndefined();
  });
  it("ограничивает список лимитом", () => {
    const urls = Array.from({ length: 10 }, (_, i) => `/img-${i}.png`);
    expect(normalizeImages(urls, base, 3).map((image) => image.url)).toHaveLength(3);
  });
  it("игнорирует не-строки и безадресные кандидаты", () => {
    expect(normalizeImages([42, "", "  "], base)).toEqual([]);
  });
});

describe("collapseWhitespace / decodeEntities / cleanDescription", () => {
  it("collapseWhitespace схлопывает и обрезает", () => {
    expect(collapseWhitespace("  a \u00a0 b\u2007c ")).toBe("a b c");
  });
  it("decodeEntities декодирует имена и числовые сущности", () => {
    expect(decodeEntities("a &amp; b &lt;tag&gt; &quot;q&quot; &#x41;")).toBe('a & b <tag> "q" A');
  });
  it("cleanDescription ограничивает длину 20 000", () => {
    const long = "a".repeat(25_000);
    expect(cleanDescription(long)).toHaveLength(20_000);
    expect(cleanDescription("  ")).toBeUndefined();
  });
});
