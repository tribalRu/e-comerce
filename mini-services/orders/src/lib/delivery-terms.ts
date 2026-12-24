// Справочник сроков доставки по областям/городам для ТК.
// auto уточняется средним по доставленным заказам, manual не перезаписывается.

import { db } from "@/lib/db";

export const DELIVERY_CARRIERS = ["post", "yandex", "ozon"] as const;
export type DeliveryCarrier = (typeof DELIVERY_CARRIERS)[number];

export function isDeliveryCarrier(value: unknown): value is DeliveryCarrier {
  return typeof value === "string" && (DELIVERY_CARRIERS as readonly string[]).includes(value);
}

/** Нормализация области/города для сравнения: регистр, ё, префиксы/суффиксы. */
export function normalizePlace(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(г\.?|город|п\.?|пос\.?|поселок|с\.?|село|д\.?|деревня|рп|пгт)\s+/, "")
    .replace(/^республика\s+/, "")
    .replace(/\s+(область|обл\.?|край|республика|ао)$/, "")
    .trim();
}

/** Календарные дни между созданием и получением заказа (не меньше 0). */
export function actualDeliveryDays(createdAt: Date, deliveredAt: Date): number {
  const start = Date.UTC(createdAt.getFullYear(), createdAt.getMonth(), createdAt.getDate());
  const end = Date.UTC(deliveredAt.getFullYear(), deliveredAt.getMonth(), deliveredAt.getDate());
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

export interface DeliveryTermRow {
  carrier: string;
  region: string;
  city: string;
  days: number;
  source: string;
  samples: number;
}

/** Уточнить справочник по доставленному заказу (best-effort вызывается из админки). */
export async function refineTermFromDelivered(order: {
  delivery: string;
  carrier: string;
  addressRegion: string;
  addressCity: string;
  createdAt: Date;
  deliveredAt: Date | null;
}): Promise<void> {
  if (
    order.delivery !== "courier" ||
    !isDeliveryCarrier(order.carrier) ||
    !order.addressCity.trim() ||
    !order.deliveredAt
  ) {
    return;
  }
  const cityKey = normalizePlace(order.addressCity);
  if (!cityKey) return;
  const regionKey = normalizePlace(order.addressRegion);
  const actual = actualDeliveryDays(order.createdAt, order.deliveredAt);

  const rows = await db.deliveryTerm.findMany({ where: { carrier: order.carrier } });
  const existing = rows.find(
    (row) =>
      normalizePlace(row.city) === cityKey &&
      (!regionKey || !normalizePlace(row.region) || normalizePlace(row.region) === regionKey),
  );

  if (!existing) {
    await db.deliveryTerm.create({
      data: {
        carrier: order.carrier,
        region: order.addressRegion.trim(),
        city: order.addressCity.trim(),
        days: actual,
        source: "auto",
        samples: 1,
      },
    });
    return;
  }
  if (existing.source === "manual") return;

  const samples = existing.samples + 1;
  const days = Math.round((existing.days * existing.samples + actual) / samples);
  await db.deliveryTerm.update({
    where: { id: existing.id },
    data: { days, samples },
  });
}

/** Сроки из справочника по городу (и при желании ТК/региону). */
export async function lookupDeliveryTerms(input: {
  carrier?: string;
  city?: string;
  region?: string;
}): Promise<DeliveryTermRow[]> {
  const cityKey = normalizePlace(input.city ?? "");
  if (!cityKey) return [];
  const carrier = isDeliveryCarrier(input.carrier) ? input.carrier : undefined;
  const regionKey = normalizePlace(input.region ?? "");

  const rows = await db.deliveryTerm.findMany({
    where: carrier ? { carrier } : {},
    orderBy: [{ region: "asc" }, { city: "asc" }, { carrier: "asc" }],
    select: {
      carrier: true,
      region: true,
      city: true,
      days: true,
      source: true,
      samples: true,
    },
  });
  return rows.filter(
    (row) =>
      normalizePlace(row.city) === cityKey &&
      (!regionKey || normalizePlace(row.region) === regionKey),
  );
}
