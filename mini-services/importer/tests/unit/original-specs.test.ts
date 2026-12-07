// Оригиналы EN для учёта из сырых характеристик источника.

import { describe, expect, it } from "vitest";
import { pickOriginalSpecs } from "../../src/lib/original-specs";

describe("pickOriginalSpecs", () => {
  it("берёт EN-значения линейки и персонажа", () => {
    expect(
      pickOriginalSpecs({ productLine: "Signature", character: "Barbie" }),
    ).toEqual({ lineOriginal: "Signature", characterOriginal: "Barbie" });
  });

  it("обрезает пробелы и отбрасывает пустые значения", () => {
    expect(
      pickOriginalSpecs({ productLine: "  Signature  ", character: "   " }),
    ).toEqual({ lineOriginal: "Signature" });
  });

  it("нестроковые значения и отсутствующие поля отбрасываются", () => {
    expect(pickOriginalSpecs({ character: 42 })).toEqual({});
    expect(pickOriginalSpecs(undefined)).toEqual({});
  });

  it("значение длиннее 80 символов обрезается", () => {
    const result = pickOriginalSpecs({ productLine: "x".repeat(100) });
    expect(result.lineOriginal).toHaveLength(80);
  });
});
