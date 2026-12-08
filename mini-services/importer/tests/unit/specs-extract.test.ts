import { describe, expect, it } from "vitest";
import {
  extractSpecsFromFeatures,
  extractSpecsFromPairs,
} from "../../src/lib/scrapers/specs";

/**
 * Детерминированный разбор характеристик источника.
 *
 * Amazon отдаёт пары «подпись → значение», Walmart — строки, где подпись
 * склеена со значением («Age groupAdult»). Неизвестные подписи пропускаются:
 * молча превращать «что угодно» в характеристику нельзя.
 */

describe("extractSpecsFromPairs (Amazon)", () => {
  it("подпись и значение превращаются в характеристику", () => {
    expect(extractSpecsFromPairs([{ name: "Material", value: "Vinyl" }])).toEqual({
      material: "Vinyl",
    });
  });

  it("неизвестная подпись игнорируется", () => {
    expect(extractSpecsFromPairs([{ name: "ASIN", value: "B0CHX2XFLN" }])).toEqual({});
  });

  it("Subject Character → персонаж (Amazon)", () => {
    expect(
      extractSpecsFromPairs([{ name: "Subject Character", value: "Teela" }]),
    ).toEqual({ character: "Teela" });
  });

  it("дата первого появления даёт год выпуска", () => {
    expect(
      extractSpecsFromPairs([{ name: "Date First Available", value: "September 12, 2023" }]),
    ).toEqual({ releaseYear: 2023 });
  });

  it("количество деталей становится числом", () => {
    expect(extractSpecsFromPairs([{ name: "Number of pieces", value: "3" }])).toEqual({
      pieces: 3,
    });
  });

  it("пустое значение не закрывает следующее", () => {
    expect(
      extractSpecsFromPairs([
        { name: "Material", value: "" },
        { name: "Material", value: "Vinyl" },
      ]),
    ).toEqual({ material: "Vinyl" });
  });
});

describe("extractSpecsFromFeatures (Walmart)", () => {
  it("склеенная подпись отделяется от значения", () => {
    expect(extractSpecsFromFeatures(["Age groupAdult"])).toEqual({ ageGroups: ["Adult"] });
  });

  it("самая длинная подпись выигрывает", () => {
    expect(extractSpecsFromFeatures(["Material typeVinyl"])).toEqual({ material: "Vinyl" });
  });

  it("неизвестная подпись пропускается", () => {
    expect(extractSpecsFromFeatures(["Display LCD"])).toEqual({});
  });
});
