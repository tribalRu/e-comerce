import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  actualDeliveryDays,
  isDeliveryCarrier,
  lookupDeliveryTerms,
  normalizePlace,
  refineTermFromDelivered,
} from "@/lib/delivery-terms";

const CREATED = new Date("2026-12-01T10:00:00");
const DELIVERED = new Date("2026-12-05T18:00:00");

beforeEach(async () => {
  await db.deliveryTerm.deleteMany();
  await db.order.deleteMany();
});

describe("normalizePlace", () => {
  it("нормализует регистр, префиксы города и суффиксы области", () => {
    expect(normalizePlace("  г. Омск ")).toBe("омск");
    expect(normalizePlace("Омская область")).toBe("омская");
    expect(normalizePlace("Омская обл.")).toBe("омская");
    expect(normalizePlace("Город Москва")).toBe("москва");
    expect(normalizePlace("Санкт-Петербург")).toBe("санкт-петербург");
  });

  it("ё заменяется на е", () => {
    expect(normalizePlace("Орёл")).toBe("орел");
  });
});

describe("actualDeliveryDays", () => {
  it("считает календарные дни от создания до получения", () => {
    expect(actualDeliveryDays(CREATED, DELIVERED)).toBe(4);
  });

  it("получение в тот же день - 0, дата раньше - 0", () => {
    expect(actualDeliveryDays(CREATED, new Date("2026-12-01T23:00:00"))).toBe(0);
    expect(actualDeliveryDays(CREATED, new Date("2026-11-30T10:00:00"))).toBe(0);
  });
});

describe("isDeliveryCarrier", () => {
  it("знает только три ТК", () => {
    expect(isDeliveryCarrier("yandex")).toBe(true);
    expect(isDeliveryCarrier("post")).toBe(true);
    expect(isDeliveryCarrier("ozon")).toBe(true);
    expect(isDeliveryCarrier("cdek")).toBe(false);
    expect(isDeliveryCarrier("")).toBe(false);
  });
});

describe("refineTermFromDelivered", () => {
  const order = (overrides: Record<string, unknown> = {}) => ({
    delivery: "courier",
    carrier: "yandex",
    addressRegion: "Омская область",
    addressCity: "Омск",
    createdAt: CREATED,
    deliveredAt: DELIVERED,
    ...overrides,
  });

  it("создаёт auto-строку по доставленному заказу", async () => {
    await refineTermFromDelivered(order());
    const rows = await db.deliveryTerm.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      carrier: "yandex",
      region: "Омская область",
      city: "Омск",
      days: 4,
      source: "auto",
      samples: 1,
    });
  });

  it("уточняет auto-строку средним по samples", async () => {
    await refineTermFromDelivered(order());
    // Второй заказ доставлен за 8 дней → (4*1 + 8) / 2 = 6
    await refineTermFromDelivered(
      order({ createdAt: new Date("2026-12-01T10:00:00"), deliveredAt: new Date("2026-12-09T12:00:00") }),
    );
    const row = await db.deliveryTerm.findFirst();
    expect(row).toMatchObject({ days: 6, samples: 2, source: "auto" });
  });

  it("ручную строку не перезаписывает", async () => {
    await db.deliveryTerm.create({
      data: {
        carrier: "yandex",
        region: "Омская область",
        city: "Омск",
        days: 2,
        source: "manual",
        samples: 0,
      },
    });
    await refineTermFromDelivered(order());
    const row = await db.deliveryTerm.findFirst();
    expect(row).toMatchObject({ days: 2, source: "manual", samples: 0 });
  });

  it("находит строку с другим написанием региона/города", async () => {
    await db.deliveryTerm.create({
      data: {
        carrier: "post",
        region: "Омская обл.",
        city: "г. Омск",
        days: 5,
        source: "auto",
        samples: 1,
      },
    });
    await refineTermFromDelivered(
      order({
        carrier: "post",
        createdAt: new Date("2026-12-01T10:00:00"),
        deliveredAt: new Date("2026-12-08T10:00:00"),
      }),
    );
    const row = await db.deliveryTerm.findFirst();
    expect(row).toMatchObject({ days: 6, samples: 2 });
    expect(await db.deliveryTerm.count()).toBe(1);
  });

  it("самовывоз, без ТК, без города и без deliveredAt - пропуск", async () => {
    await refineTermFromDelivered(order({ delivery: "pickup" }));
    await refineTermFromDelivered(order({ carrier: "" }));
    await refineTermFromDelivered(order({ addressCity: "" }));
    await refineTermFromDelivered(order({ deliveredAt: null }));
    expect(await db.deliveryTerm.count()).toBe(0);
  });
});

describe("lookupDeliveryTerms", () => {
  beforeEach(async () => {
    await db.deliveryTerm.createMany({
      data: [
        { carrier: "yandex", region: "Омская область", city: "Омск", days: 4 },
        { carrier: "post", region: "Омская область", city: "Омск", days: 6 },
        { carrier: "yandex", region: "Московская область", city: "Химки", days: 1 },
      ],
    });
  });

  it("находит сроки по городу без учёта регистра и префиксов", async () => {
    const rows = await lookupDeliveryTerms({ city: "г. Омск" });
    expect(rows.map((row) => ({ carrier: row.carrier, days: row.days }))).toEqual([
      { carrier: "post", days: 6 },
      { carrier: "yandex", days: 4 },
    ]);
  });

  it("фильтрует по ТК и региону", async () => {
    expect(
      (await lookupDeliveryTerms({ carrier: "yandex", city: "Омск" })).map((r) => r.days),
    ).toEqual([4]);
    expect(
      (await lookupDeliveryTerms({ city: "Омск", region: "Омская обл." })).map((r) => r.days),
    ).toEqual([6, 4]);
    expect(await lookupDeliveryTerms({ city: "Омск", region: "Томская область" })).toEqual([]);
  });

  it("неизвестный город - пусто", async () => {
    expect(await lookupDeliveryTerms({ city: "Урюпинск" })).toEqual([]);
    expect(await lookupDeliveryTerms({ city: "" })).toEqual([]);
  });
});
