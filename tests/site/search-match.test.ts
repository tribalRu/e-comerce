import { describe, expect, it } from "vitest";
import { buildFtsQuery, matchesProductSearch } from "@/lib/search";

const base = {
  name: "Кукла Барби Модница",
  description: "Кукла в розовом платье",
  brand: "Барби",
  brandOriginal: "Barbie",
  sourceName: "Barbie Fashion Doll",
  searchTerms: JSON.stringify(["кукла барби модница", "kukla barbi modnica", "barbie fashion doll"]),
  sourceCodes: JSON.stringify({ mattel: "JJX97", sku: "DL-023A", upc: "194735123456" }),
};

describe("matchesProductSearch", () => {
  it("находит по русскому названию и части слова", () => {
    expect(matchesProductSearch(base, "барби")).toBe(true);
    expect(matchesProductSearch(base, "модн")).toBe(true);
    expect(matchesProductSearch(base, "ёлка")).toBe(false);
  });

  it("находит по английскому названию и части слова", () => {
    expect(matchesProductSearch(base, "fashion")).toBe(true);
    expect(matchesProductSearch(base, "barbie")).toBe(true);
  });

  it("учитывает опечатки в русском и английском", () => {
    expect(matchesProductSearch(base, "барбй")).toBe(true);
    expect(matchesProductSearch(base, "baribe")).toBe(true);
  });

  it("находит по транслиту и смешанному запросу", () => {
    expect(matchesProductSearch(base, "barbi")).toBe(true);
    expect(matchesProductSearch(base, "kukla modnica")).toBe(true);
  });

  it("находит по коду производителя и площадок без учёта регистра", () => {
    expect(matchesProductSearch(base, "jjx97")).toBe(true);
    expect(matchesProductSearch(base, "DL023A")).toBe(true);
    expect(matchesProductSearch(base, "194735")).toBe(false);
  });

  it("требует совпадения всех слов и не находит постороннее", () => {
    expect(matchesProductSearch(base, "кукла барби")).toBe(true);
    expect(matchesProductSearch(base, "кукла трансформер")).toBe(false);
    expect(matchesProductSearch(base, "zzzzzz")).toBe(false);
  });

  it("пустой запрос пропускает товар", () => {
    expect(matchesProductSearch(base, "   ")).toBe(true);
    expect(matchesProductSearch(base, "!!!")).toBe(false);
  });
});

describe("buildFtsQuery", () => {
  it("строит префиксные токены через неявное AND", () => {
    expect(buildFtsQuery("  Кукла   Барби ")).toBe("кукла* барби*");
    expect(buildFtsQuery("Ёлка")).toBe("елка*");
  });

  it("пустой или без букв/цифр запрос даёт null", () => {
    expect(buildFtsQuery("   ")).toBeNull();
    expect(buildFtsQuery("!!!")).toBeNull();
  });
});
