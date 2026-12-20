import { describe, expect, it } from "vitest";
import { matchesQuery } from "@/lib/analytics-search";

const TEELA = "Barbie Signature Teela Doll From MOTU Movie";
const KRAMPUS = "Monster High Skullector Krampus Doll";

describe("поиск по названию товара", () => {
  it("подстрока в любом месте названия", () => {
    expect(matchesQuery(TEELA, "teela")).toBe(true);
    expect(matchesQuery(TEELA, "MOTU")).toBe(true);
  });

  it("регистр не важен", () => {
    expect(matchesQuery(KRAMPUS, "krampus")).toBe(true);
    expect(matchesQuery(KRAMPUS, "Krampus")).toBe(true);
    expect(matchesQuery(KRAMPUS, "KRAMPUS")).toBe(true);
  });

  it("несколько слов: все должны встречаться, порядок любой", () => {
    expect(matchesQuery(TEELA, "barbie doll")).toBe(true);
    expect(matchesQuery(TEELA, "doll barbie")).toBe(true);
    expect(matchesQuery(TEELA, "barbie krampus")).toBe(false);
  });

  it("пустой запрос пропускает всё, лишние пробелы не мешают", () => {
    expect(matchesQuery(TEELA, "")).toBe(true);
    expect(matchesQuery(TEELA, "  teela   doll ")).toBe(true);
  });
});
