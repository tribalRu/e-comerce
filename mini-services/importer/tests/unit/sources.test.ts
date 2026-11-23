import { describe, expect, it } from "vitest";
import { detectSource, normalizeUrl } from "../../src/lib/sources";
import { UnsupportedSourceError, ValidationError as ApiValidationError } from "../../src/lib/api/errors";

describe("detectSource", () => {
  it.each([
    ["https://www.amazon.com/dp/B0ABC12345", "amazon"],
    ["https://amazon.com/dp/B0ABC12345", "amazon"],
    ["http://amznstore.amazon.com/", "amazon"],
    ["https://www.walmart.com/ip/123", "walmart"],
    ["https://walmart.com/ip/123", "walmart"],
    ["https://www.target.com/p/-/A-111", "target"],
    ["https://www.mattel.com/products/barbie", "mattel"],
    ["https://shop.mattel.com/products/x", "mattel"],
    ["https://www.youloveit.com/products/x", "youloveit"],
  ])("detectSource(%s) = %s", (url, expected) => {
    expect(detectSource(url)).toBe(expected);
  });

  it.each(["https://evilamazon.com/dp/B0ABC12345", "https://sub.evil.com/x"])(
    "rejects %s as unknown",
    (url) => {
      expect(() => detectSource(url)).toThrow(UnsupportedSourceError);
    },
  );

  it("отвергает пустой URL «https://» (hostname равен '')", () => {
    expect(() => detectSource("https://")).toThrow(UnsupportedSourceError);
  });

  it("отвергает «https://www.» — после стрипа «www.» hostname пустой", () => {
    expect(new URL("https://www.").hostname).toBe("www.");
    expect(() => detectSource("https://www.")).toThrow(UnsupportedSourceError);
  });

  it.each([
    "https://www.amazon.de/dp/B0ABC12345",
    "https://amzn.to/xyz",
    "https://a.co/xyz",
    "https://example.com/item",
    "not-a-url",
  ])("rejects %s", (url) => {
    expect(() => detectSource(url)).toThrow(UnsupportedSourceError);
  });
});

describe("normalizeUrl — Amazon", () => {
  it("собирает канонический /dp/<ASIN> из /dp/ и /gp/product/", () => {
    expect(normalizeUrl("https://www.amazon.com/dp/B0ABC12345?x=1#frag", "amazon")).toBe(
      "https://www.amazon.com/dp/B0ABC12345",
    );
    expect(normalizeUrl("https://amazon.com/gp/product/B0ABC12345", "amazon")).toBe(
      "https://www.amazon.com/dp/B0ABC12345",
    );
  });

  it("нормализует ASIN к верхнему регистру", () => {
    expect(normalizeUrl("https://www.amazon.com/dp/b0abc12345", "amazon")).toBe(
      "https://www.amazon.com/dp/B0ABC12345",
    );
  });

  it("поднимает ValidationError, если ASIN не извлекается", () => {
    expect(() => normalizeUrl("https://www.amazon.com/dp/", "amazon")).toThrow(ApiValidationError);
    expect(() => normalizeUrl("https://www.amazon.com/anything-else", "amazon")).toThrow(ApiValidationError);
  });
});

describe("normalizeUrl — прочие источники", () => {
  it("убирает hash и трекинговые параметры, нижний регистр хоста", () => {
    const result = normalizeUrl(
      "https://Walmart.com/IP/123?utm_source=x&ref=y#hash",
      "walmart",
    );
    expect(result).toBe("https://walmart.com/IP/123");
  });

  it("убирает трекинговые параметры и utm_*, сохраняя остальные", () => {
    const result = normalizeUrl("https://www.mattel.com/products/x?utm_source=x&ref=y&token=keep", "mattel");
    expect(result).toBe("https://www.mattel.com/products/x?token=keep");
  });

  it("поднимает ValidationError на битом URL", () => {
    expect(() => normalizeUrl("not a url", "mattel")).toThrow(ApiValidationError);
  });

  it("сохраняет query не-трекеров для walmart", () => {
    const result = normalizeUrl("https://www.walmart.com/ip/123?sort=price", "walmart");
    expect(result).toBe("https://www.walmart.com/ip/123?sort=price");
  });
});
