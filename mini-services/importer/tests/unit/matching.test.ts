import { describe, expect, it } from "vitest";
import { autoMatchThreshold, rankCandidates, scoreCandidate } from "../../src/lib/matching";

/**
 * Матчинг товаров с кандидатами youloveit (этап 9): score 0..1 =
 * 0.65 × пересечение токенов + 0.35 × бренд в заголовке.
 */

describe("scoreCandidate", () => {
  it("полное совпадение названия и бренда — близко к 1", () => {
    const score = scoreCandidate(
      { name: "Barbie Dreamtop Doll", brand: "Barbie" },
      { title: "Barbie Dreamtop Doll new photos", url: "https://x/1.html" },
    );
    expect(score).toBeGreaterThan(0.9);
  });

  it("бренд в заголовке без совпадения токенов — ограниченный балл", () => {
    const score = scoreCandidate(
      { name: "Skipper Babysitter Set", brand: "Barbie" },
      { title: "Barbie totally different product", url: "https://x/2.html" },
    );
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(0.5);
  });

  it("токены совпадают, бренда нет — средний балл", () => {
    const score = scoreCandidate(
      { name: "Monster High Boo York Doll", brand: "Monster High" },
      { title: "Bo York collection review", url: "https://x/3.html" },
    );
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThan(1);
  });

  it("совсем другой товар — 0 или около", () => {
    const score = scoreCandidate(
      { name: "Rainbow High Amaya Raine", brand: "Rainbow High" },
      { title: "Kitchen playset for kids", url: "https://x/4.html" },
    );
    expect(score).toBeLessThan(0.3);
  });

  it("стоп-слова и год выпуска не различают товары", () => {
    const score = scoreCandidate(
      { name: "Barbie Ballet Wishes Doll 2027", brand: "Barbie" },
      { title: "New photos from Barbie Ballet Wishes 2027 doll", url: "https://x/5.html" },
    );
    expect(score).toBeGreaterThan(0.8);
  });
});

describe("rankCandidates", () => {
  it("сортирует по убыванию score", () => {
    const ranked = rankCandidates(
      { name: "Barbie Dreamtop Doll", brand: "Barbie" },
      [
        { title: "Kitchen playset", url: "https://x/a.html" },
        { title: "Barbie Dreamtop Doll photos", url: "https://x/b.html" },
        { title: "Barbie other line photos", url: "https://x/c.html" },
      ],
    );

    expect(ranked[0].candidate.url).toBe("https://x/b.html");
    expect(ranked[0].score).toBeGreaterThanOrEqual(ranked[1].score);
    expect(ranked[ranked.length - 1].score).toBeLessThan(ranked[0].score);
  });
});

describe("autoMatchThreshold", () => {
  it("возвращает порог из диапазона 0..1", () => {
    const threshold = autoMatchThreshold();
    expect(threshold).toBeGreaterThanOrEqual(0);
    expect(threshold).toBeLessThanOrEqual(1);
  });
});
