import { describe, expect, it } from "vitest";
import {
  collectProtectedPhrases,
  cyrillicRatio,
  protectCodes,
  protectText,
  restoreText,
  validateTranslation,
} from "../../src/lib/translate/template";
import { ScraperError } from "../../src/lib/scrapers/base";

/**
 * Шаблон перевода (этап 9): плейсхолдеры защищают бренды/коды/числа,
 * пост-валидация отбрасывает ответы не на русском.
 */

describe("protectText / restoreText", () => {
  it("бренд заменяется плейсхолдером и восстанавливается 1:1", () => {
    const protectedText = protectText("Barbie Dreamhouse Playset", ["Barbie", "Dreamhouse"]);
    // Номера плейсхолдеров зависят от порядка (длинные — первыми), проверяем суть
    expect(protectedText.protected).toMatch(/⟦\d⟧ ⟦\d⟧ Playset/);

    const restored = restoreText(protectedText.protected, protectedText.mapping);
    expect(restored).toBe("Barbie Dreamhouse Playset");
  });

  it("более длинные фразы защищаются первыми", () => {
    const protectedText = protectText("Barbie Dreamhouse", ["Barbie", "Barbie Dreamhouse"]);
    expect(protectedText.protected).toBe("⟦1⟧");
    expect(protectedText.mapping.get("⟦1⟧")).toBe("Barbie Dreamhouse");
  });

  it("неизвестные плейсхолдеры вычищаются при восстановлении", () => {
    expect(restoreText("Кукла ⟦99⟧ и ⟦3⟧ имя", new Map([["⟦3⟧", "Барби"]]))).toBe(
      "Кукла и Барби имя",
    );
  });
});

describe("protectCodes", () => {
  it("ASIN, UPC и числа с единицами уходят в плейсхолдеры", () => {
    const { protected: text, mapping } = protectCodes(
      "Doll is 11.5 inch tall, ASIN B0ABCD1234, upc 0887961701234, since 2024",
    );

    expect(text).not.toContain("B0ABCD1234");
    expect(text).not.toContain("0887961701234");
    expect([...mapping.values()]).toContain("B0ABCD1234");
    expect([...mapping.values()]).toContain("0887961701234");
    expect([...mapping.values()].some((value) => value.includes("11.5"))).toBe(true);
  });
});

describe("collectProtectedPhrases", () => {
  it("бренд + значения character/productLine/license", () => {
    const phrases = collectProtectedPhrases({
      brand: "Barbie",
      specs: { character: "Skipper", productLine: "Dreamhouse", material: "Plastic" },
    });

    expect(phrases).toContain("Barbie");
    expect(phrases).toContain("Skipper");
    expect(phrases).toContain("Dreamhouse");
    expect(phrases).not.toContain("Plastic");
  });
});

describe("cyrillicRatio", () => {
  it("доля слов с кириллицей: латинские бренды не мешают", () => {
    expect(cyrillicRatio("Кукла Барби")).toBe(1);
    expect(cyrillicRatio("Barbie doll")).toBe(0);
    expect(cyrillicRatio("")).toBe(0);
    // Смешанный текст: 1 слово из 3 с кириллицей
    expect(cyrillicRatio("Кукла Barbie Dreamtop")).toBeCloseTo(1 / 3, 5);
  });
});

describe("validateTranslation", () => {
  const nameProtected = protectText("Barbie Dreamtop Doll", ["Barbie"]);

  it("корректный ответ восстанавливает плейсхолдеры", () => {
    const result = validateTranslation(
      nameProtected,
      protectText("The doll is 11.5 inch tall", ["11.5 inch"]),
      { nameRu: "Кукла ⟦1⟧ Dreamtop", descriptionRu: "Кукла высотой ⟦1⟧." },
    );

    expect(result.nameRu).toBe("Кукла Barbie Dreamtop");
    expect(result.descriptionRu).toContain("11.5 inch");
  });

  it("бренд и линейка латиницей не отклоняют русский перевод", () => {
    // Боевой случай: бренд, линейка и тип товара защищены плейсхолдерами,
    // модель переводит остальное — доля кириллицы считается по её словам.
    const protectedName = protectText("Barbie Team Roll to Reveal Basketball Player Doll", [
      "Barbie",
      "Team Roll to Reveal",
      "Basketball Player Doll",
    ]);

    const result = validateTranslation(protectedName, null, {
      nameRu: `${protectedName.protected} Кукла баскетболистки`,
    });

    expect(result.nameRu).toBe(
      "Barbie Team Roll to Reveal Basketball Player Doll Кукла баскетболистки",
    );
  });

  it("пустой nameRu — ScraperError", () => {
    expect(() =>
      validateTranslation(nameProtected, null, { nameRu: "  " }),
    ).toThrow(ScraperError);
  });

  it("латинское nameRu — ScraperError (не похож на русский)", () => {
    expect(() =>
      validateTranslation(nameProtected, null, { nameRu: "Barbie Dreamtop Doll" }),
    ).toThrow(ScraperError);
  });

  it("латинское descriptionRu — ScraperError", () => {
    expect(() =>
      validateTranslation(nameProtected, protectText("Doll", []), {
        nameRu: "Кукла Barbie",
        descriptionRu: "Doll description in english",
      }),
    ).toThrow(ScraperError);
  });
});
