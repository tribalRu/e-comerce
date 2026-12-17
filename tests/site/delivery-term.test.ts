// Предварительный срок доставки: формат срока из виджета Яндекса,
// подпись самовывоза и срока в карточке адреса.

import { describe, expect, it } from "vitest";
import {
  addressTermLabel,
  formatYandexTerm,
  offerTerm,
  PICKUP_TERM,
} from "@/lib/delivery-term";

// Локальные даты: тест не зависит от часового пояса машины
const NOW = new Date(2026, 11, 17, 12, 0); // 17 декабря 2026
const iso = (date: Date) => date.toISOString();

describe("formatYandexTerm", () => {
  it("через 6 дней: от 6 дней и дата", () => {
    expect(formatYandexTerm(iso(new Date(2026, 11, 23, 3)), NOW)).toBe(
      "от 6 дней, к 23 декабря",
    );
  });

  it("сегодня и завтра словами", () => {
    expect(formatYandexTerm(iso(new Date(2026, 11, 17, 23)), NOW)).toBe("сегодня");
    expect(formatYandexTerm(iso(new Date(2026, 11, 18, 10)), NOW)).toBe("завтра");
  });

  it("прошедшая дата не бывает отрицательной", () => {
    expect(formatYandexTerm(iso(new Date(2026, 11, 10)), NOW)).toBe("сегодня");
  });

  it("пустое и битое значение", () => {
    expect(formatYandexTerm("", NOW)).toBe("");
    expect(formatYandexTerm("not-a-date", NOW)).toBe("");
  });
});

describe("offerTerm", () => {
  it("берёт дату из offer", () => {
    expect(
      offerTerm({ delivery_interval_min: iso(new Date(2026, 11, 23, 3)) }, NOW),
    ).toBe("от 6 дней, к 23 декабря");
  });

  it("нет offer или даты - пусто", () => {
    expect(offerTerm(undefined, NOW)).toBe("");
    expect(offerTerm({}, NOW)).toBe("");
  });
});

describe("addressTermLabel", () => {
  it("самовывоз всегда от 3 часов", () => {
    expect(addressTermLabel("pickup", "")).toBe(PICKUP_TERM);
  });

  it("перевозчик показывает сохранённый срок", () => {
    expect(addressTermLabel("carrier", "от 6 дней, к 23 декабря")).toBe(
      "от 6 дней, к 23 декабря",
    );
    expect(addressTermLabel("carrier", "")).toBe("");
  });
});
