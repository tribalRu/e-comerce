import { expect, it, describe } from "vitest";
import {
  importRequestSchema,
  isHttpUrl,
  MAX_IMPORT_URLS,
  normalizeUrlForComparison,
  formatZodIssues,
} from "../../../src/lib/validation/import";

describe("Валидация POST /api/imports", () => {
  it("принимает 1–5 URL и обрезает пробелы", () => {
    const ok = importRequestSchema.safeParse({
      urls: ["  https://www.amazon.com/dp/B0ABCDEF12  "],
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.urls).toEqual(["https://www.amazon.com/dp/B0ABCDEF12"]);
    }

    const max = Array.from({ length: 5 }, (_, i) => `https://www.amazon.com/dp/B0AX0${i}`);
    expect(importRequestSchema.safeParse({ urls: max }).success).toBe(true);
    expect(MAX_IMPORT_URLS).toBe(5);
  });

  it("отвергает пустой массив", () => {
    const result = importRequestSchema.safeParse({ urls: [] });
    expect(result.success).toBe(false);
    expect(formatZodIssues(result.error as never)).toEqual(expect.arrayContaining([expect.stringContaining("urls")]));
  });

  it("отвергает больше 5 URL", () => {
    const six = Array.from({ length: 6 }, (_, i) => `https://www.amazon.com/dp/B0ABC0${i}`);
    const result = importRequestSchema.safeParse({ urls: six });
    expect(result.success).toBe(false);
    expect(formatZodIssues(result.error as never)).toEqual(
      expect.arrayContaining([expect.stringContaining("5")]),
    );
  });

  it("отвергает не-URL", () => {
    expect(importRequestSchema.safeParse({ urls: ["not-a-url"] }).success).toBe(false);
  });

  it("отвергает дубликаты после нормализации", () => {
    const urls = [
      "https://www.amazon.com/dp/B0DUP12345",
      "https://amazon.com/dp/B0DUP12345/",
      "https://amazon.com/dp/B0DUP12345?utm_source=x#frag",
      "https://Walmart.com/IP/123",
      "https://walmart.com/IP/123",
    ];
    const result = importRequestSchema.safeParse({ urls });
    expect(result.success).toBe(false);
    const messages = formatZodIssues(result.error as never).join("\n");
    expect(messages).toContain("Дубликат URL");
  });

  it("принимает разные схемы http/https и хост без www", () => {
    const ok = importRequestSchema.safeParse({
      urls: ["http://www.amazon.com/dp/B0ABC12345", "https://walmart.com/ip/77"],
    });
    expect(ok.success).toBe(true);
  });

  it("отвергает не-http(s) протоколы", () => {
    for (const url of ["ftp://amazon.com/x", "javascript:alert(1)", "amazon.com/dp/B0ABC12345"]) {
      expect(importRequestSchema.safeParse({ urls: [url] }).success).toBe(false);
      expect(isHttpUrl(url)).toBe(false);
    }
  });

  it("отвергает URL длиннее 2048", () => {
    const longUrl = `https://www.amazon.com/dp/${"B0".repeat(2000)}`;
    expect(importRequestSchema.safeParse({ urls: [longUrl] }).success).toBe(false);
  });
});

describe("normalizeUrlForComparison", () => {
  it("игнорирует www, регистр домена, hash и пустой путь", () => {
    expect(normalizeUrlForComparison("https://WWW.Amazon.com/dp/X#/")).toBe("amazon.com/dp/X");
    expect(normalizeUrlForComparison("https://amazon.com//dp/X/")).toBe("amazon.com//dp/X");
  });

  it("null для не-URL", () => {
    expect(normalizeUrlForComparison("not-a-url")).toBeNull();
  });
});
