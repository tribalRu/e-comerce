import { describe, expect, it } from "vitest";
import { validateSpecsOutput, REVIEW_MARKER } from "../../src/lib/translate";
import type { SpecOptionRow } from "../../src/lib/siteApi";

/**
 * Проверка характеристик после перевода (этап 9).
 *
 * Правила: словарное значение приоритетно над ответом модели; значение вне
 * справочника помечается «[ПРОВЕРИТЬ]» и попадает в warnings; недоступный
 * справочник не ломает перевод.
 */

const row = (field: string, value: string): SpecOptionRow => ({
  id: 1,
  field,
  value,
  parentField: "",
  parentValue: "",
  sort: 0,
});

const dictionary = [
  row("dollType", "Кукла моды"),
  row("material", "Пластик"),
  row("hairColor", "Блонд"),
];

describe("validateSpecsOutput", () => {
  it("словарные значения сохраняются, даже если модель их не вернула", () => {
    const result = validateSpecsOutput({ specs: {} }, { dollType: "Кукла моды" }, dictionary);

    expect(result.specs.dollType).toBe("Кукла моды");
    expect(result.warnings).toEqual([]);
  });

  it("значение модели не переопределяет словарное", () => {
    const result = validateSpecsOutput(
      { specs: { material: "Пластичный материал" } },
      { material: "Пластик" },
      dictionary,
    );

    expect(result.specs.material).toBe("Пластик");
    expect(result.warnings).toEqual([]);
  });

  it("значение вне справочника помечается и попадает в warnings", () => {
    const result = validateSpecsOutput({ specs: { articulation: "5 точек" } }, {}, dictionary);

    expect(result.specs.articulation).toBe("5 точек [ПРОВЕРИТЬ]");
    expect(result.warnings).toEqual([
      "articulation: «5 точек» — нет в справочнике, проверьте",
    ]);
  });

  it("значение из справочника остаётся без маркера", () => {
    const result = validateSpecsOutput({ specs: { hairColor: "Блонд" } }, {}, dictionary);

    expect(result.specs.hairColor).toBe("Блонд");
    expect(result.warnings).toEqual([]);
  });

  it("маркер модели снимается, если значение есть в справочнике", () => {
    const result = validateSpecsOutput(
      { specs: { hairColor: "Блонд [ПРОВЕРИТЬ]" } },
      {},
      dictionary,
    );

    expect(result.specs.hairColor).toBe("Блонд");
    expect(result.warnings).toEqual([]);
  });

  it("маркер учитывается в лимите поля", () => {
    const result = validateSpecsOutput(
      { specs: { series: "Очень длинное название серии" } },
      {},
      dictionary,
    );

    const series = result.specs.series as string;
    expect(series.length).toBeLessThanOrEqual(80);
    expect(series.endsWith(REVIEW_MARKER)).toBe(true);
  });

  it("поле, которого нет в справочнике, помечается", () => {
    const result = validateSpecsOutput({ specs: { series: "Dreamtop" } }, {}, dictionary);

    expect(result.specs.series).toBe("Dreamtop [ПРОВЕРИТЬ]");
    expect(result.warnings).toEqual([
      "series: «Dreamtop» — нет в справочнике, проверьте",
    ]);
  });

  it("недоступный словарь не ломает перевод", () => {
    const result = validateSpecsOutput({ specs: { articulation: "5 точек" } }, {}, null);

    expect(result.specs.articulation).toBe("5 точек");
    expect(result.warnings).toEqual([]);
  });

  it("недоступный словарь сохраняет значение модели без маркера", () => {
    const result = validateSpecsOutput(
      { specs: { articulation: "5 точек [ПРОВЕРИТЬ]" } },
      {},
      null,
    );

    expect(result.specs.articulation).toBe("5 точек");
    expect(result.warnings).toEqual([]);
  });

  it("пустой словарь не помечает значения", () => {
    const result = validateSpecsOutput({ specs: { articulation: "5 точек" } }, {}, []);

    expect(result.specs.articulation).toBe("5 точек");
    expect(result.warnings).toEqual([]);
  });

  it("значение из другого поля справочника помечается", () => {
    const result = validateSpecsOutput({ specs: { material: "Блонд" } }, {}, dictionary);

    expect(result.specs.material).toBe("Блонд [ПРОВЕРИТЬ]");
    expect(result.warnings).toEqual([
      "material: «Блонд» — нет в справочнике, проверьте",
    ]);
  });

  it("warning показывает обрезанное значение", () => {
    const long =
      "Очень длинное название серии коллекционной куклы с дополнительными аксессуарами и подарком";
    expect(long.length).toBeGreaterThan(80);

    const result = validateSpecsOutput({ specs: { series: long } }, {}, dictionary);

    expect((result.specs.series as string).length).toBeLessThanOrEqual(80);
    expect(result.warnings).toEqual([
      `series: «${long.slice(0, 80)}» — нет в справочнике, проверьте`,
    ]);
  });

  it("мультиполя не попадают в характеристики — сайт ждёт их списками", () => {
    const result = validateSpecsOutput(
      { specs: { highlights: "Яркая кукла", dollType: "Кукла моды" } },
      { ageGroups: "Дошкольники" },
      dictionary,
    );

    expect(result.specs.ageGroups).toBeUndefined();
    expect(result.specs.highlights).toBeUndefined();
    expect(result.specs.dollType).toBe("Кукла моды");
    expect(result.warnings).toEqual([]);
  });

  it("числа и булевы переносятся как есть", () => {
    const result = validateSpecsOutput(
      { specs: { pieces: 5, collectible: true } },
      {},
      dictionary,
    );

    expect(result.specs.pieces).toBe(5);
    expect(result.specs.collectible).toBe(true);
    expect(result.warnings).toEqual([]);
  });
});
