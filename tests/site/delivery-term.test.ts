// Предварительный срок доставки: абсолютная дата из виджета Яндекса,
// опрос кэша виджета и подпись самовывоза/срока в карточке адреса.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addressTermLabel,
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

describe("addressTermLabel", () => {
  it("самовывоз всегда от 3 часов", () => {
    expect(addressTermLabel("pickup", "")).toBe(PICKUP_TERM);
  });

  it("перевозчик показывает сохранённый срок", () => {
    expect(addressTermLabel("carrier", "к 23 декабря")).toBe("к 23 декабря");
    expect(addressTermLabel("carrier", "")).toBe("");
  });
});
