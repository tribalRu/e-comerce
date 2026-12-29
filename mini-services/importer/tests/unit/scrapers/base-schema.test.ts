import { describe, expect, it } from "vitest";
import { normalizedItemSchema } from "../../../src/lib/scrapers/base";

/**
 * Обогащённый контракт NormalizedItem (этап 9): specs/sourceCodes —
 * опциональные поля, адаптеры заполняют по мере возможностей, старые
 * адаптеры без них продолжают проходить схему.
 */

const baseItem = {
  name: "Barbie Dreamhouse 2024",
  brand: "Barbie",
  description: "Dollhouse playset",
  originalPrice: 199.99,
  originalCurrency: "USD",
  images: [{ url: "https://example.com/a.jpg" }],
  sourceUrl: "https://www.amazon.com/dp/B0ABCD1234",
  source: "amazon",
};

describe("normalizedItemSchema — обогащение (этап 9)", () => {
  it("без specs/sourceCodes — валидно (обратная совместимость)", () => {
    const parsed = normalizedItemSchema.safeParse(baseItem);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.specs).toBeUndefined();
      expect(parsed.data.sourceCodes).toBeUndefined();
    }
  });

  it("specs/sourceCodes проходят валидацию и сохраняются", () => {
    const parsed = normalizedItemSchema.safeParse({
      ...baseItem,
      specs: {
        character: "Barbie",
        productLine: "Dreamhouse",
        material: "Plastic",
        releaseYear: 2024,
        "Country of Origin": "China",
      },
      sourceCodes: { amazon: "B0ABCD1234", upc: "0887961701234" },
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.specs).toMatchObject({ character: "Barbie", releaseYear: 2024 });
      expect(parsed.data.sourceCodes).toEqual({ amazon: "B0ABCD1234" });
    }
  });

  it("частичные sourceCodes — валидны", () => {
    const parsed = normalizedItemSchema.safeParse({
      ...baseItem,
      sourceCodes: { target: "87654321" },
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.sourceCodes).toEqual({ target: "87654321" });
    }
  });

  it("UPC игнорируется и не попадает в sourceCodes", () => {
    const parsed = normalizedItemSchema.safeParse({
      ...baseItem,
      sourceCodes: { amazon: "B0ABCD1234", upc: "0887961701234" },
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.sourceCodes).toEqual({ amazon: "B0ABCD1234" });
    }
  });

  it("specs не-объект (строка) отклоняется", () => {
    const parsed = normalizedItemSchema.safeParse({
      ...baseItem,
      specs: "plastic",
    });

    expect(parsed.success).toBe(false);
  });
});
