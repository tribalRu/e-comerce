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
  row("ageGroups", "Дошкольники"),
  row("articulation", "шарниры"),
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
      { specs: { articulation: "Очень длинное описание подвижности куклы" } },
      {},
      dictionary,
    );

    const articulation = result.specs.articulation as string;
    expect(articulation.length).toBeLessThanOrEqual(120);
    expect(articulation.endsWith(REVIEW_MARKER)).toBe(true);
  });

  it("поле, которого нет в справочнике, не помечается", () => {
    const result = validateSpecsOutput({ specs: { series: "Dreamtop" } }, {}, dictionary);

    expect(result.specs.series).toBe("Dreamtop");
    expect(result.warnings).toEqual([]);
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
    const long = "Очень длинное описание подвижности ".repeat(6);
    expect(long.length).toBeGreaterThan(120);

    const result = validateSpecsOutput({ specs: { articulation: long } }, {}, dictionary);

    expect((result.specs.articulation as string).length).toBeLessThanOrEqual(120);
    expect(result.warnings).toEqual([
      `articulation: «${long.slice(0, 120)}» — нет в справочнике, проверьте`,
    ]);
  });

  it("мультиполе не выбрасывается — список доезжает массивом", () => {
    const result = validateSpecsOutput(
      { specs: { dollType: "Кукла моды" } },
      { ageGroups: ["Дошкольники"] },
      dictionary,
    );

    expect(result.specs.ageGroups).toEqual(["Дошкольники"]);
    expect(result.specs.dollType).toBe("Кукла моды");
    expect(result.warnings).toEqual([]);
  });

  it("элемент списка вне справочника помечается", () => {
    const result = validateSpecsOutput({ specs: {} }, { ageGroups: ["Школьники"] }, dictionary);

    expect(result.specs.ageGroups).toEqual(["Школьники [ПРОВЕРИТЬ]"]);
    expect(result.warnings).toHaveLength(1);
  });

  it("строка от модели в списковом поле превращается в массив", () => {
    const result = validateSpecsOutput(
      { specs: { ageGroups: "Дошкольники" } },
      {},
      dictionary,
    );

    expect(result.specs.ageGroups).toEqual(["Дошкольники"]);
    expect(result.warnings).toEqual([]);
  });

  it("числа и булевы из passthrough переносятся как есть", () => {
    const result = validateSpecsOutput({ specs: {} }, {}, dictionary, {
      releaseYear: 2023,
      collectible: true,
    });

    expect(result.specs.releaseYear).toBe(2023);
    expect(result.specs.collectible).toBe(true);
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

  // Повторный перевод карточки: значения приходят уже с маркером.
  it("значение с маркером не получает второй маркер", () => {
    const result = validateSpecsOutput(
      { specs: {} },
      { articulation: "5 точек [ПРОВЕРИТЬ]" },
      dictionary,
    );

    expect(result.specs.articulation).toBe("5 точек [ПРОВЕРИТЬ]");
    expect(result.warnings).toEqual([
      "articulation: «5 точек» — нет в справочнике, проверьте",
    ]);
  });

  it("значение с маркером проверяется по справочнику без маркера", () => {
    const result = validateSpecsOutput(
      { specs: {} },
      { material: "Пластик [ПРОВЕРИТЬ]" },
      dictionary,
    );

    expect(result.specs.material).toBe("Пластик");
    expect(result.warnings).toEqual([]);
  });

  it("элемент списка, совпадающий с размеченным, не дублируется", () => {
    const result = validateSpecsOutput(
      { specs: { ageGroups: ["Школьники"] } },
      { ageGroups: ["Школьники [ПРОВЕРИТЬ]"] },
      dictionary,
    );

    expect(result.specs.ageGroups).toEqual(["Школьники [ПРОВЕРИТЬ]"]);
  });

  it("поле без справочника не получает маркер", () => {
    const result = validateSpecsOutput(
      { specs: { highlights: ["Пышное платье"] } },
      {},
      dictionary,
    );

    expect(result.specs.highlights).toEqual(["Пышное платье"]);
    expect(result.warnings).toEqual([]);
  });

  it("значение вне формы сайта отбрасывается", () => {
    const result = validateSpecsOutput(
      { specs: { releaseYear: 1200, character: 42, height: 30 } },
      {},
      dictionary,
    );

    expect(result.specs).toEqual({});
  });

  it("двойной маркер не дублируется", () => {
    const result = validateSpecsOutput(
      { specs: {} },
      { articulation: "5 точек [ПРОВЕРИТЬ] [ПРОВЕРИТЬ]" },
      dictionary,
    );

    expect(result.specs.articulation).toBe("5 точек [ПРОВЕРИТЬ]");
  });
});
