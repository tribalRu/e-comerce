import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  applyFreedomSurcharge,
  createExchangeRate,
  effectiveExchangeRate,
  isSubsequentFreedomTopUp,
  monthRange,
} from "@/lib/exchange-rates";

beforeEach(async () => {
  await db.exchangeRate.deleteMany();
});

describe("курсы валют", () => {
  it("надбавка Freedom +1% с округлением до 4 знаков", () => {
    expect(applyFreedomSurcharge(92.5)).toBe(93.425);
    expect(applyFreedomSurcharge(100)).toBe(101);
  });

  it("последующее пополнение: не первое в месяце или сумма выше 25 000 ₽", () => {
    expect(isSubsequentFreedomTopUp({ existingInMonth: 0, amountRUB: 25_000 })).toBe(false);
    expect(isSubsequentFreedomTopUp({ existingInMonth: 1, amountRUB: 1_000 })).toBe(true);
    expect(isSubsequentFreedomTopUp({ existingInMonth: 0, amountRUB: 25_001 })).toBe(true);
  });

  it("границы месяца считаются в UTC", () => {
    const { start, end } = monthRange(new Date("2026-12-27T15:00:00Z"));
    expect(start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("эффективный курс: Freedom с надбавкой только у последующих", () => {
    expect(
      effectiveExchangeRate({ source: "freedom", rate: 90, isSubsequent: true }),
    ).toBe(90.9);
    expect(
      effectiveExchangeRate({ source: "freedom", rate: 90, isSubsequent: false }),
    ).toBe(90);
    expect(effectiveExchangeRate({ source: "unired", rate: 90, isSubsequent: true })).toBe(90);
  });

  it("первое пополнение Freedom до 25 000 ₽ — без надбавки, второе — +1%", async () => {
    const first = await createExchangeRate({
      source: "freedom",
      rate: 90,
      date: new Date("2026-12-05T10:00:00Z"),
      amountRUB: 20_000,
    });
    expect(first.isSubsequent).toBe(false);
    expect(first.rate).toBe(90);

    const second = await createExchangeRate({
      source: "freedom",
      rate: 91,
      date: new Date("2026-12-20T10:00:00Z"),
      amountRUB: 5_000,
    });
    expect(second.isSubsequent).toBe(true);
    expect(second.rate).toBe(91.91);

    // В следующем месяце снова первое пополнение — льготный курс
    const nextMonth = await createExchangeRate({
      source: "freedom",
      rate: 93,
      date: new Date("2027-01-02T10:00:00Z"),
      amountRUB: 25_000,
    });
    expect(nextMonth.isSubsequent).toBe(false);
    expect(nextMonth.rate).toBe(93);
  });

  it("первое пополнение Freedom больше 25 000 ₽ — сразу +1%", async () => {
    const created = await createExchangeRate({
      source: "freedom",
      rate: 92,
      date: new Date("2026-12-10T10:00:00Z"),
      amountRUB: 30_000,
    });
    expect(created.isSubsequent).toBe(true);
    expect(created.rate).toBe(92.92);
  });

  it("источники кроме freedom не меняют курс", async () => {
    const created = await createExchangeRate({
      source: "unired",
      rate: 89.25,
      date: new Date("2026-12-10T10:00:00Z"),
    });
    expect(created.rate).toBe(89.25);
    expect(created.isSubsequent).toBe(false);
  });
});
