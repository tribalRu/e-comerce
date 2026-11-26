import { describe, expect, it } from "vitest";
import { buildSearchTerms, slugifyName, transliterateRuToEn } from "@/lib/translit";

/**
 * Поисковый индекс товара (этап 9): термины RU + транслитерация, чтобы
 * «Барби» находилась и по «barbi»/«Barbie» (через brandOriginal).
 */

describe("transliterateRuToEn", () => {
  it("переводит кириллицу в латиницу в нижнем регистре", () => {
    expect(transliterateRuToEn("Барби")).toBe("barbi");
  });

  it("латиницу и цифры не меняет", () => {
    expect(transliterateRuToEn("Barbie 2024")).toBe("barbie 2024");
  });
});

describe("slugifyName", () => {
  it("совместим с прежним поведением (slug из RU-названия)", () => {
    expect(slugifyName("Кукла «Мия»")).toBe("kukla-miya");
    expect(slugifyName("!!!")).toBe("tovar");
  });
});

describe("buildSearchTerms", () => {
  it("RU-название добавляется и транслитом", () => {
    const terms = JSON.parse(buildSearchTerms({ name: "Кукла Барби" })) as string[];
    expect(terms).toContain("кукла барби");
    expect(terms).toContain("kukla barbi");
  });

  it("EN-варианты берутся из brandOriginal/sourceName без транслита", () => {
    const terms = JSON.parse(
      buildSearchTerms({
        name: "Кукла Барби",
        sourceName: "Barbie Fashion Doll",
        brand: "Барби",
        brandOriginal: "Barbie",
      }),
    ) as string[];
    expect(terms).toContain("кукла барби");
    expect(terms).toContain("kukla barbi");
    expect(terms).toContain("barbie fashion doll");
    expect(terms).toContain("барби");
    expect(terms).toContain("barbie");
  });

  it("детерминирован и без дублей", () => {
    const input = { name: "Кукла Мия", brand: "КуклаМаркет" };
    expect(buildSearchTerms(input)).toBe(buildSearchTerms({ ...input }));
    const terms = JSON.parse(buildSearchTerms(input)) as string[];
    expect(new Set(terms).size).toBe(terms.length);
  });

  it("пустые и null значения игнорируются", () => {
    expect(buildSearchTerms({ name: null, brand: "  " })).toBe("[]");
  });

  it("ё нормализуется в е", () => {
    const terms = JSON.parse(buildSearchTerms({ name: "Ёлка" })) as string[];
    expect(terms).toContain("елка");
  });
});
