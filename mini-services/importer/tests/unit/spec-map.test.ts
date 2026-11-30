import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SpecOptionRow } from "../../src/lib/siteApi";
import {
  loadSpecDictionary,
  mapSpecs,
  mapSpecValue,
  resetSpecDictionary,
} from "../../src/lib/spec-map";

/**
 * Словарный маппинг EN → RU (этап 9): первый проход без LLM — точные
 * совпадения со словарём сайта и встроенные алиасы.
 */

const dictionary: SpecOptionRow[] = [
  { id: 1, field: "hairColor", value: "Блонд", parentField: "", parentValue: "", sort: 0 },
  { id: 2, field: "hairColor", value: "Брюнет", parentField: "", parentValue: "", sort: 1 },
  { id: 3, field: "material", value: "Пластик", parentField: "", parentValue: "", sort: 0 },
  { id: 4, field: "material", value: "Текстиль", parentField: "", parentValue: "", sort: 1 },
  { id: 5, field: "countryOfOrigin", value: "Китай", parentField: "", parentValue: "", sort: 0 },
  { id: 6, field: "eyeColor", value: "Голубые", parentField: "", parentValue: "", sort: 0 },
  { id: 7, field: "activity", value: "Школа", parentField: "", parentValue: "", sort: 0 },
  { id: 8, field: "ageGroups", value: "Дошкольники", parentField: "", parentValue: "", sort: 0 },
];

beforeEach(() => {
  loadSpecDictionary(dictionary);
});

afterEach(() => {
  resetSpecDictionary();
});

describe("mapSpecValue", () => {
  it("EN-алиас → значение словаря", () => {
    expect(mapSpecValue("hairColor", "Blonde")).toEqual({ value: "Блонд", needsReview: false });
    expect(mapSpecValue("material", "Plastic")).toEqual({ value: "Пластик", needsReview: false });
    expect(mapSpecValue("countryOfOrigin", "China")).toEqual({ value: "Китай", needsReview: false });
  });

  it("регистр и пунктуация не важны", () => {
    expect(mapSpecValue("hairColor", "blonde.")).toEqual({ value: "Блонд", needsReview: false });
    expect(mapSpecValue("eyeColor", "  Blue ")).toEqual({ value: "Голубые", needsReview: false });
  });

  it("RU-значение уже в словаре — проходит как есть", () => {
    expect(mapSpecValue("material", "пластик")).toEqual({ value: "Пластик", needsReview: false });
  });

  it("алиас без значения в словаре этого поля — needsReview", () => {
    // «Blonde» есть в алиасах, но в словаре нет поля hairColor «Блонд»? — есть.
    // Проверяем отсутствие в чужом поле: «Блонд» не значение material.
    expect(mapSpecValue("material", "Blonde")).toEqual({ value: null, needsReview: true });
  });

  it("неизвестное значение — null + needsReview (остаток уходит в LLM)", () => {
    expect(mapSpecValue("hairColor", "Silver-lavender")).toEqual({
      value: null,
      needsReview: true,
    });
  });

  it("пустая строка — null без флага проверки", () => {
    expect(mapSpecValue("hairColor", "   ")).toEqual({ value: null, needsReview: false });
  });
});

describe("mapSpecs", () => {
  it("разделяет на сопоставленные и остаток", () => {
    const result = mapSpecs({
      material: "Plastic",
      hairColor: "Blonde",
      character: "Skipper",
      skip: 42,
      empty: "  ",
    });

    expect(result.mapped).toEqual({ material: "Пластик", hairColor: "Блонд" });
    expect(result.unmatched).toEqual({ character: "Skipper" });
  });

  it("пустой вход — пустой результат", () => {
    expect(mapSpecs({})).toEqual({ mapped: {}, unmatched: {}, passthrough: {} });
  });

  it("список сопоставляется по элементам", () => {
    const result = mapSpecs({ ageGroups: ["Preschool"] });

    expect(result.mapped.ageGroups).toEqual(["Дошкольники"]);
    expect(result.unmatched.ageGroups).toBeUndefined();
  });

  it("непокрытый элемент списка уходит в остаток массивом", () => {
    const result = mapSpecs({ ageGroups: ["Preschool", "Silver-lavender"] });

    expect(result.mapped.ageGroups).toEqual(["Дошкольники"]);
    expect(result.unmatched.ageGroups).toEqual(["Silver-lavender"]);
  });

  it("число переносится насквозь", () => {
    const result = mapSpecs({ releaseYear: 2023 });

    expect(result.passthrough.releaseYear).toBe(2023);
    expect(result.mapped.releaseYear).toBeUndefined();
  });

  it("уже русское значение не уходит в LLM", () => {
    const result = mapSpecs({ series: "Кукла моды 2026" });

    expect(result.mapped.series).toBe("Кукла моды 2026");
    expect(result.unmatched.series).toBeUndefined();
  });
});
