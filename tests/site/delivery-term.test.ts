// Предварительный срок доставки: абсолютная дата из виджета Яндекса,
// опрос кэша виджета и подпись самовывоза/срока в карточке адреса.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addressTermLabel,
  deliveryTermRows,
  formatUsRussiaDeliveryWeeks,
  formatYandexTerm,
  offerTerm,
  PICKUP_TERM,
  waitForTerm,
} from "@/lib/delivery-term";

const iso = (date: Date) => date.toISOString();
const TARGET = iso(new Date(2026, 11, 23, 3)); // 23 декабря 2026

describe("formatYandexTerm", () => {
  it("абсолютная дата: не устаревает со временем", () => {
    expect(formatYandexTerm(TARGET)).toBe("к 23 декабря");
  });

  it("пустое и битое значение", () => {
    expect(formatYandexTerm("")).toBe("");
    expect(formatYandexTerm("not-a-date")).toBe("");
  });
});

describe("offerTerm", () => {
  it("берёт дату из offer", () => {
    expect(offerTerm({ delivery_interval_min: TARGET })).toBe("к 23 декабря");
  });

  it("нет offer или даты - пусто", () => {
    expect(offerTerm(undefined)).toBe("");
    expect(offerTerm({})).toBe("");
  });
});

describe("waitForTerm", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("offer уже в кэше - отвечает сразу", async () => {
    await expect(
      waitForTerm(() => ({ delivery_interval_min: TARGET })),
    ).resolves.toBe("к 23 декабря");
  });

  it("offer появился позже - дожидается", async () => {
    vi.useFakeTimers();
    let offer: { delivery_interval_min?: string } | undefined;
    const promise = waitForTerm(() => offer);
    offer = { delivery_interval_min: TARGET };
    await vi.advanceTimersByTimeAsync(250);
    await expect(promise).resolves.toBe("к 23 декабря");
  });

  it("срока нет - пусто по таймауту", async () => {
    vi.useFakeTimers();
    const promise = waitForTerm(() => undefined);
    await vi.advanceTimersByTimeAsync(3000);
    await expect(promise).resolves.toBe("");
  });
});

describe("formatUsRussiaDeliveryWeeks", () => {
  it("заглушка 3-6 нед", () => {
    expect(formatUsRussiaDeliveryWeeks()).toBe("3-6 нед");
  });

  it("мин = макс - одно число", () => {
    expect(formatUsRussiaDeliveryWeeks({ min: 5, max: 5 })).toBe("5 нед");
  });

  it("значения из будущего модуля закупок", () => {
    expect(formatUsRussiaDeliveryWeeks({ min: 4, max: 8 })).toBe("4-8 нед");
  });

  it("некорректные значения - пусто", () => {
    expect(formatUsRussiaDeliveryWeeks({ min: 0, max: 6 })).toBe("");
    expect(formatUsRussiaDeliveryWeeks({ min: 6, max: 3 })).toBe("");
    expect(formatUsRussiaDeliveryWeeks({ min: Number.NaN, max: 6 })).toBe("");
  });
});

describe("deliveryTermRows", () => {
  it("две строки: США → Россия и по России", () => {
    expect(deliveryTermRows("к 23 декабря")).toEqual([
      { label: "Доставка США → Россия", term: "3-6 нед", known: true },
      { label: "Доставка по России", term: "к 23 декабря", known: true },
    ]);
  });

  it("без срока по России - фолбэк по тарифам ТК", () => {
    expect(deliveryTermRows("")).toEqual([
      { label: "Доставка США → Россия", term: "3-6 нед", known: true },
      { label: "Доставка по России", term: "По тарифам ТК", known: false },
    ]);
  });

  it("принимает мин-макс из закупок", () => {
    expect(deliveryTermRows("к 23 декабря", { min: 4, max: 9 })[0]?.term).toBe("4-9 нед");
  });

  it("без статуса «Под заказ» — только строка по России", () => {
    expect(deliveryTermRows("к 23 декабря", undefined, false)).toEqual([
      { label: "Доставка по России", term: "к 23 декабря", known: true },
    ]);
  });
});

describe("addressTermLabel", () => {
  it("самовывоз всегда от 3 часов", () => {
    expect(addressTermLabel("pickup", "")).toBe(PICKUP_TERM);
  });

  it("перевозчик показывает сохранённый срок", () => {
    expect(addressTermLabel("carrier", "к 23 декабря")).toBe("к 23 декабря");
    expect(addressTermLabel("carrier", "")).toBe("");
  });
});
