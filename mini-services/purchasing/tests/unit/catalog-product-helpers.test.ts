import { describe, expect, it } from "vitest";
import {
  catalogProductCodeValues,
  catalogProductOrderName,
} from "@/lib/catalog-types";

describe("позиция каталога для заказа", () => {
  it("название берётся на английском, русское — только фолбэк", () => {
    expect(
      catalogProductOrderName({
        name: "Монстер Хай Скуллектор Крампус",
        sourceName: "Monster High Skullector Krampus Doll",
      }),
    ).toBe("Monster High Skullector Krampus Doll");
    expect(catalogProductOrderName({ name: "Кукла", sourceName: "" })).toBe("Кукла");
  });

  it("из JSON кодов площадок оставляет только значения", () => {
    expect(catalogProductCodeValues('{"mattel":"JKM52"}')).toBe("JKM52");
    expect(
      catalogProductCodeValues('{"amazon":"B001","upc":["111","222"],"target":""}'),
    ).toBe("B001");
    expect(catalogProductCodeValues("B001, 194735344062, JKM52")).toBe("B001, JKM52");
    expect(catalogProductCodeValues("B001, B001")).toBe("B001, B001");
    expect(catalogProductCodeValues("JKM52")).toBe("JKM52");
    expect(catalogProductCodeValues("")).toBe("");
  });
});
