import { describe, expect, it } from "vitest";
import { normalizeSpecs } from "../../src/lib/spec-shape";

/**
 * Нормализатор формы характеристик — зеркало сайта (parseSpecsInput).
 *
 * Сайт отвергает неверные типы и лишние длины (400), а importer не должен
 * падать из-за одной строки источника: нормализатор приводит значение к
 * допустимой форме или отбрасывает его.
 */

describe("normalizeSpecs", () => {
  it("строка обрезается по лимиту поля", () => {
    expect(normalizeSpecs({ material: "x".repeat(200) }).material).toHaveLength(80);
  });

  it("неизвестный ключ и пустое значение отбрасываются", () => {
    expect(normalizeSpecs({ foo: "bar", material: "   " })).toEqual({});
  });

  it("строка в списковом поле превращается в массив", () => {
    expect(normalizeSpecs({ theme: "Fashion" }).theme).toEqual(["Fashion"]);
  });

  it("лишние элементы списка отбрасываются", () => {
    const values = Array.from({ length: 12 }, (_, i) => `Theme ${i}`);
    expect(normalizeSpecs({ theme: values }).theme).toHaveLength(10);
  });

  it("число вне диапазона и дробное отбрасываются", () => {
    expect(normalizeSpecs({ releaseYear: 1200 })).toEqual({});
    expect(normalizeSpecs({ pieces: 2.5 })).toEqual({});
  });

  it("число из строки берётся первым целым", () => {
    expect(normalizeSpecs({ ageMaxYears: "4 years" }).ageMaxYears).toBe(4);
  });

  it("возраст берётся по верхней границе диапазона", () => {
    expect(normalizeSpecs({ ageMaxYears: "3-5 years" }).ageMaxYears).toBe(5);
    expect(normalizeSpecs({ releaseYear: "September 12, 2023" }).releaseYear).toBe(2023);
  });

  it("булево из строки распознаётся", () => {
    expect(normalizeSpecs({ chokingHazard: "yes" }).chokingHazard).toBe(true);
    expect(normalizeSpecs({ batteriesRequired: "нет" }).batteriesRequired).toBe(false);
    expect(normalizeSpecs({ collectible: "maybe" })).toEqual({});
  });
});
