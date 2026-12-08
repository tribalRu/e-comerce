// Слияние характеристик при refresh: новые непустые значения побеждают,
// отсутствующие/пустые сохраняют прежние.

import { describe, expect, it } from "vitest";
import { mergeSpecsJson } from "@/lib/spec-merge";

const parse = (value: string) => JSON.parse(value) as Record<string, unknown>;

describe("mergeSpecsJson", () => {
  it("пустой ответ источника не стирает прежние значения", () => {
    const merged = parse(
      mergeSpecsJson(JSON.stringify({ material: "Пластик", pieces: 1 }), JSON.stringify({})),
    );
    expect(merged).toEqual({ material: "Пластик", pieces: 1 });
  });

  it("непустые новые значения побеждают", () => {
    const merged = parse(
      mergeSpecsJson(JSON.stringify({ character: "Виктория" }), JSON.stringify({ character: "Teela" })),
    );
    expect(merged.character).toBe("Teela");
  });

  it("пустые строки и массивы не затирают прежние", () => {
    const merged = parse(
      mergeSpecsJson(
        JSON.stringify({ material: "Пластик", theme: ["fantasy"], hairColor: "Blonde" }),
        JSON.stringify({ material: "", theme: [], hairColor: " " }),
      ),
    );
    expect(merged).toEqual({ material: "Пластик", theme: ["fantasy"], hairColor: "Blonde" });
  });

  it("dimensions сливаются по полям: новые размеры добавляются к прежним", () => {
    const merged = parse(
      mergeSpecsJson(
        JSON.stringify({ dimensions: { heightIn: 12, widthIn: 7 } }),
        JSON.stringify({ dimensions: { heightIn: 13, depthIn: 3 } }),
      ),
    );
    expect(merged.dimensions).toEqual({ heightIn: 13, widthIn: 7, depthIn: 3 });
  });

  it("ноль — значимое значение, а не пустое", () => {
    const merged = parse(
      mergeSpecsJson(JSON.stringify({ weightLb: 2 }), JSON.stringify({ weightLb: 0 })),
    );
    expect(merged.weightLb).toBe(0);
  });

  it("битый JSON с любой стороны не роняет слияние", () => {
    expect(parse(mergeSpecsJson("not json", JSON.stringify({ a: "b" })))).toEqual({ a: "b" });
    expect(parse(mergeSpecsJson(JSON.stringify({ a: "b" }), "not json"))).toEqual({ a: "b" });
  });
});
