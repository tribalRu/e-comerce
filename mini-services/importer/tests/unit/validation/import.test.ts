import { z } from "zod";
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
      "https://Walmart.com/IP/123",
      "https://walmart.com/IP/123/",
      "https://walmart.com/IP/123?a=1#x",
    ];
    const result = importRequestSchema.safeParse({ urls });
    expect(result.success).toBe(false);
    const messages = formatZodIssues(result.error as never).join("\n");
    expect(messages).toContain("Дубликат URL");
  });

  it("граница длины: ровно 2048 — ок, 2049 — ошибка", () => {
    const base = "https://www.walmart.com/ip/";
    const okUrl = base + "1".repeat(2048 - base.length);
    expect(okUrl.length).toBe(2048);
    expect(importRequestSchema.safeParse({ urls: [okUrl] }).success).toBe(true);
    expect(importRequestSchema.safeParse({ urls: [okUrl + "x"] }).success).toBe(false);
  });

  it("urls не массив / нестроковые элементы — ошибка", () => {
    expect(importRequestSchema.safeParse({ urls: "https://www.amazon.com/dp/B0ABC12345" }).success).toBe(false);
    expect(importRequestSchema.safeParse({ urls: [42] }).success).toBe(false);
    expect(importRequestSchema.safeParse({}).success).toBe(false);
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

  it("импортирует http URL с портом", () => {
    expect(importRequestSchema.safeParse({ urls: ["http://www.amazon.com:8080/dp/B0ABC12345"] }).success).toBe(true);
    // Проверка валидации — только схема http(s); ASIN/ASIN-less URL — на уровне detectSource.
    expect(importRequestSchema.safeParse({ urls: ["http://www.amazon.com:8080/dp/"] }).success).toBe(true);
  });

  it("отвергает URL длиннее 2048", () => {
    const longUrl = `https://www.amazon.com/dp/${"B0".repeat(2000)}`;
    expect(importRequestSchema.safeParse({ urls: [longUrl] }).success).toBe(false);
  });

  it("границы дубликатов: порт + пустой путь", () => {
    // Дубликаты с разными портами различны, дубликаты без пути — одинаковы.
    const distinct = importRequestSchema.safeParse({
      urls: ["https://www.walmart.com:8080/ip/123", "https://www.walmart.com:8081/ip/123"],
    });
    expect(distinct.success).toBe(true);
    const dups = importRequestSchema.safeParse({
      urls: ["https://www.walmart.com/ip/123", "https://www.walmart.com:80/ip/123/", "https://www.walmart.com/ip/123"],
    });
    expect(dups.success).toBe(false);
  });
  it("форматZodIssues: все типы проблем — с путём и без пути", () => {
    const pathIssue = importRequestSchema.safeParse({ urls: [1, 2] });
    expect(pathIssue.success).toBe(false);
    const messages = formatZodIssues(pathIssue.error as never);
    expect(messages).toEqual(expect.arrayContaining([expect.stringContaining("urls")]));

    const topIssue = z.string().safeParse(42).error;
    expect(topIssue).toBeDefined();
    expect(formatZodIssues(topIssue as never)).toEqual(["Invalid input: expected string, received number"]);
  });

  it("не-URL в массиве не ломает superRefine (null ключа)", () => {
    expect(importRequestSchema.safeParse({ urls: ["not-a-url"] }).success).toBe(false);
    expect(importRequestSchema.safeParse({ urls: ["https://a.example/x", "not-a-url"] }).success).toBe(false);
  });
});

describe("normalizeUrlForComparison", () => {
  it("домен без пути: ключ приводится к '<host>/'", () => {
    expect(normalizeUrlForComparison("https://a.example")).toBe("a.example/");
    expect(normalizeUrlForComparison("https://a.example/")).toBe("a.example/");
    expect(normalizeUrlForComparison("https://a.example//")).toBe("a.example/");
  });

  it("подпути: дубликаты по одинаковому пути с разной картиной", () => {
    expect(normalizeUrlForComparison("https://a.example/x")).toBe("a.example/x");
    expect(normalizeUrlForComparison("https://a.example/x/")).toBe("a.example/x");
  });

  it("null для не-URL, относительные и пустые пути", () => {
    expect(normalizeUrlForComparison("not-a-url")).toBeNull();
    expect(normalizeUrlForComparison("")).toBeNull();
    expect(normalizeUrlForComparison("https://a.example/x:")).toBe("a.example/x:");
    expect(normalizeUrlForComparison("https://a.example:8080/x")).toBe("a.example:8080/x");
    expect(normalizeUrlForComparison("https://A.EXAMPLE/x")).toBe("a.example/x");
    expect(normalizeUrlForComparison("https://a.example/x/")).toBe("a.example/x");
    expect(normalizeUrlForComparison("https://a.example/x/?q=1")).toBe("a.example/x?q=1");
  });
});
