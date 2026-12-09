// Сопоставление id поля формы с ключом реестра характеристик.

import { describe, expect, it } from "vitest";
import { resolveSpecKey } from "@/components/shop/admin/spec-visibility";

describe("resolveSpecKey", () => {
  it("точное совпадение после нормализации", () => {
    expect(resolveSpecKey("pe-spec-haircolor")).toBe("hairColor");
    expect(resolveSpecKey("pe-spec-skinTone")).toBe("skinTone");
    expect(resolveSpecKey("pe-spec-price-is-not-field")).toBeNull();
  });

  it("единственный префиксный вариант (haircolo → hairColor)", () => {
    expect(resolveSpecKey("pe-spec-haircolo")).toBe("hairColor");
  });

  it("поле вне реестра не скрывается (null = показывать)", () => {
    expect(resolveSpecKey("pe-spec-agemax")).toBeNull();
  });

  it("распознаёт новые поля", () => {
    expect(resolveSpecKey("pe-spec-editionsize")).toBe("editionSize");
    expect(resolveSpecKey("pe-spec-bodtype")).toBeNull();
    expect(resolveSpecKey("pe-spec-bodytype")).toBe("bodyType");
  });
});
