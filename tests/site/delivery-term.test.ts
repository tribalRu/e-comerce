// Предварительный срок доставки: длительность в днях из виджета Яндекса,
// опрос кэша виджета и подпись самовывоза/срока в карточке адреса.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addressTermLabel,
  deliveryTermRows,
  formatArrivalDate,
  formatDaysTerm,
  formatUsRussiaDeliveryWeeks,
  offerTerm,
  parseDaysTerm,
  PICKUP_TERM,
  termHeadline,
  waitForTerm,
  yandexDeliveryDays,
} from "@/lib/delivery-term";

const iso = (date: Date) => date.toISOString();
const NOW = new Date(2026, 11, 19, 12); // 19 декабря 2026
const TARGET = iso(new Date(2026, 11, 23, 3)); // 23 декабря 2026 = +4 дня

describe("yandexDeliveryDays", () => {
  it("считает календарные дни до даты виджета", () => {
    expect(yandexDeliveryDays(TARGET, NOW)).toBe(4);
  });

  it("пустое и битое значение", () => {
    expect(yandexDeliveryDays("", NOW)).toBeNull();
    expect(yandexDeliveryDays("not-a-date", NOW)).toBeNull();
  });
});

describe("formatDaysTerm", () => {
  it("склоняет дни", () => {
    expect(formatDaysTerm(1)).toBe("1 день");
    expect(formatDaysTerm(2)).toBe("2 дня");
    expect(formatDaysTerm(4)).toBe("4 дня");
    expect(formatDaysTerm(5)).toBe("5 дней");
    expect(formatDaysTerm(11)).toBe("11 дней");
    expect(formatDaysTerm(21)).toBe("21 день");
  });

  it("сегодня и отрицательные", () => {
    expect(formatDaysTerm(0)).toBe("сегодня");
    expect(formatDaysTerm(-1)).toBe("");
  });
});

describe("offerTerm", () => {
  it("превращает дату виджета в количество дней", () => {
    expect(offerTerm({ delivery_interval_min: TARGET }, NOW)).toBe("4 дня");
  });

  it("нет offer или даты - пусто", () => {
    expect(offerTerm(undefined, NOW)).toBe("");
    expect(offerTerm({}, NOW)).toBe("");
  });
});

describe("waitForTerm", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("offer уже в кэше - отвечает сразу", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    await expect(
      waitForTerm(() => ({ delivery_interval_min: TARGET })),
    ).resolves.toBe("4 дня");
  });

  it("offer появился позже - дожидается", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    let offer: { delivery_interval_min?: string } | undefined;
    const promise = waitForTerm(() => offer);
    offer = { delivery_interval_min: TARGET };
    await vi.advanceTimersByTimeAsync(250);
    await expect(promise).resolves.toBe("4 дня");
  });

  it("срока нет - пусто по таймауту", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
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

describe("formatArrivalDate / parseDaysTerm", () => {
  it("дата = сегодня + дни доставки", () => {
    expect(formatArrivalDate(4, NOW)).toBe("к 23 декабря");
    expect(formatArrivalDate(4, new Date(2026, 11, 20, 12))).toBe("к 24 декабря");
  });

  it("разбирает сохранённую длительность", () => {
    expect(parseDaysTerm("4 дня")).toBe(4);
    expect(parseDaysTerm("1 день")).toBe(1);
    expect(parseDaysTerm("11 дней")).toBe(11);
    expect(parseDaysTerm("сегодня")).toBe(0);
    expect(parseDaysTerm("к 23 декабря")).toBeNull();
  });
});

describe("deliveryTermRows", () => {
  it("две строки: США → Россия и по России", () => {
    expect(deliveryTermRows("4 дня", undefined, true, false, NOW)).toEqual([
      { label: "Доставка США → Россия", term: "3-6 нед", known: true },
      { label: "Доставка по России", term: "к 23 декабря", known: true },
    ]);
  });

  it("дата сдвигается вместе с текущим днём", () => {
    const tomorrow = new Date(2026, 11, 20, 12);
    expect(deliveryTermRows("4 дня", undefined, false, false, tomorrow)[0]?.term).toBe(
      "к 24 декабря",
    );
  });

  it("без срока по России - фолбэк «После оформления заказа»", () => {
    expect(deliveryTermRows("", undefined, true, false, NOW)).toEqual([
      { label: "Доставка США → Россия", term: "3-6 нед", known: true },
      { label: "Доставка по России", term: "После оформления заказа", known: false },
    ]);
  });

  it("старая замороженная дата «к 23 декабря» не показывается", () => {
    expect(deliveryTermRows("к 23 декабря", undefined, true, false, NOW)[1]).toEqual({
      label: "Доставка по России",
      term: "После оформления заказа",
      known: false,
    });
  });

  it("принимает мин-макс из закупок", () => {
    expect(deliveryTermRows("4 дня", { min: 4, max: 9 }, true, false, NOW)[0]?.term).toBe(
      "4-9 нед",
    );
  });

  it("без статуса «Под заказ» — только строка по России", () => {
    expect(deliveryTermRows("4 дня", undefined, false, false, NOW)).toEqual([
      { label: "Доставка по России", term: "к 23 декабря", known: true },
    ]);
  });

  it("короткие подписи, когда слово «Доставка» уже есть", () => {
    expect(deliveryTermRows("4 дня", undefined, true, true, NOW)).toEqual([
      { label: "США → Россия", term: "3-6 нед", known: true },
      { label: "По России", term: "к 23 декабря", known: true },
    ]);
  });
});

describe("addressTermLabel", () => {
  it("самовывоз всегда от 3 часов", () => {
    expect(addressTermLabel("pickup", "")).toBe(PICKUP_TERM);
  });

  it("перевозчик показывает дату по сохранённой длительности, старую дату скрывает", () => {
    expect(addressTermLabel("carrier", "4 дня", NOW)).toBe("к 23 декабря");
    expect(addressTermLabel("carrier", "к 23 декабря", NOW)).toBe("");
    expect(addressTermLabel("carrier", "", NOW)).toBe("");
  });

  it("termHeadline показывает дату прибытия", () => {
    expect(termHeadline("carrier", "4 дня", NOW)).toBe("Прибудет к 23 декабря");
  });
});
