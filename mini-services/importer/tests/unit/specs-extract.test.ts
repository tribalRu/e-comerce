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

  it("Item Dimensions L x W x H → габариты в дюймах (L → глубина)", () => {
    expect(
      extractSpecsFromPairs([
        { name: "Item Dimensions L x W x H", value: '3"L x 7"W x 12.6"H' },
      ]),
    ).toEqual({ dimensions: { depthIn: 3, widthIn: 7, heightIn: 12.6 } });
  });

  it("Item Dimensions в дюймах → габариты", () => {
    expect(
      extractSpecsFromPairs([{ name: "Item Dimensions", value: "3.25 x 8 x 13 inches" }]),
    ).toEqual({ dimensions: { depthIn: 3.25, widthIn: 8, heightIn: 13 } });
  });

  it("Item Weight: унции и фунты раскладываются по единицам", () => {
    expect(extractSpecsFromPairs([{ name: "Item Weight", value: "12.32 ounces" }])).toEqual({
      weightOz: 12.32,
    });
    expect(extractSpecsFromPairs([{ name: "Item Weight", value: "1.2 pounds" }])).toEqual({
      weightLb: 1.2,
    });
  });

  it("размеры и вес не выдумываются из мусора", () => {
    expect(extractSpecsFromPairs([{ name: "Item Dimensions", value: "не указано" }])).toEqual({});
    expect(extractSpecsFromPairs([{ name: "Item Weight", value: "лёгкая" }])).toEqual({});
  });
});
