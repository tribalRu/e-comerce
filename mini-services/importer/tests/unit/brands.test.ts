import { describe, expect, it } from "vitest";
import { isMattelBrand, resolveBrand } from "../../src/lib/brands";

/**
 * Реестр брендов (этап 9): каноничное EN-имя, RU-имя, алиасы и флаг Mattel.
 * От реестра зависит защита названий в переводе и фолбек mattel.com.
 */

describe("resolveBrand", () => {
  it("точное каноничное имя — EN + RU + mattel", () => {
    expect(resolveBrand("Barbie")).toEqual({
      en: "Barbie",
      ru: "Барби",
      mattel: true,
      known: true,
    });
  });

  it("алиас без пунктуации и в другом регистре", () => {
    expect(resolveBrand("fisher price")).toEqual({
      en: "Fisher-Price",
      ru: "Фишер-Прайс",
      mattel: true,
      known: true,
    });
  });

  it("бренд с дополнением («Mattel Barbie») — самое длинное совпадение", () => {
    const resolved = resolveBrand("Mattel Barbie");
    expect(resolved.en).toBe("Barbie");
    expect(resolved.ru).toBe("Барби");
    expect(resolved.mattel).toBe(true);
  });

  it("не-Mattel бренд (LOL Surprise)", () => {
    const resolved = resolveBrand("L.O.L. Surprise!");
    expect(resolved.en).toBe("LOL Surprise");
    expect(resolved.ru).toBe("ЛОЛ Сюрприз");
    expect(resolved.mattel).toBe(false);
    expect(resolved.known).toBe(true);
  });

  it("неизвестный бренд — исходная строка, known: false, RU: null", () => {
    expect(resolveBrand("Acme Dolls")).toEqual({
      en: "Acme Dolls",
      ru: null,
      mattel: false,
      known: false,
    });
  });

  it("пустая строка и undefined — пустой результат", () => {
    expect(resolveBrand("")).toEqual({ en: "", ru: null, mattel: false, known: false });
    expect(resolveBrand(undefined)).toEqual({ en: "", ru: null, mattel: false, known: false });
  });
});

describe("isMattelBrand", () => {
  it("Mattel-бренды распознаются по алиасам", () => {
    expect(isMattelBrand("Polly Pocket")).toBe(true);
    expect(isMattelBrand("monster high")).toBe(true);
    expect(isMattelBrand("Disney Frozen")).toBe(true);
  });

  it("чужие бренды и неизвестные — false", () => {
    expect(isMattelBrand("Bratz")).toBe(false);
    expect(isMattelBrand("Acme")).toBe(false);
    expect(isMattelBrand(undefined)).toBe(false);
  });
});
