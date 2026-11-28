import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SpecOptionRow } from "../../src/lib/siteApi";
import {
  loadSpecAliases,
  loadSpecDictionary,
  mapSpecValue,
  resetSpecAliases,
  resetSpecDictionary,
} from "../../src/lib/spec-map";

/**
 * Ручной словарь EN→RU (Task 3): алиасы из БД importer'а.
 *
 * Ручной алиас приоритетнее встроенного ALIAS_TO_RU, но действует только
 * для своего поля и только если его ruValue есть в справочнике этого поля.
 */

const dictionary: SpecOptionRow[] = [
  { id: 1, field: "dollType", value: "Кукла моды", parentField: "", parentValue: "", sort: 0 },
  { id: 2, field: "dollType", value: "Кукла-малыш", parentField: "", parentValue: "", sort: 1 },
  { id: 3, field: "material", value: "Пластик", parentField: "", parentValue: "", sort: 0 },
];

beforeEach(() => {
  loadSpecDictionary(dictionary);
  loadSpecAliases([
    { field: "dollType", enValue: "Fashion Doll", ruValue: "Кукла-малыш" },
  ]);
});

afterEach(() => {
  resetSpecDictionary();
  resetSpecAliases();
});

describe("ручные алиасы характеристик", () => {
  it("алиас из БД приоритетнее встроенного", () => {
    expect(mapSpecValue("dollType", "Fashion Doll")).toEqual({
      value: "Кукла-малыш",
      needsReview: false,
    });
  });

  it("алиас действует только для своего поля", () => {
    expect(mapSpecValue("material", "Fashion Doll")).toEqual({
      value: null,
      needsReview: true,
    });
  });

  it("алиас с ruValue вне справочника игнорируется", () => {
    loadSpecAliases([
      { field: "dollType", enValue: "Fashion Doll", ruValue: "Нет такого" },
    ]);

    expect(mapSpecValue("dollType", "Fashion Doll")).toEqual({
      value: "Кукла моды",
      needsReview: false,
    });
  });

  it("resetSpecAliases очищает состояние", () => {
    resetSpecAliases();

    expect(mapSpecValue("dollType", "Fashion Doll")).toEqual({
      value: "Кукла моды",
      needsReview: false,
    });
  });
});
