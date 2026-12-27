// Схема и список справочника сроков для админки orders.

import { z } from "zod";
import { db } from "@/lib/db";
import { DELIVERY_CARRIERS } from "@/lib/delivery-terms";

export const termSchema = z.object({
  carrier: z.enum(DELIVERY_CARRIERS),
  region: z.string().trim().min(1, "Укажите регион").max(200, "Слишком длинный регион"),
  city: z.string().trim().min(1, "Укажите город").max(200, "Слишком длинный город"),
  days: z.number().int().min(0, "Срок не может быть отрицательным").max(365, "Слишком большой срок"),
});

export interface AdminDeliveryTerm {
  id: string;
  carrier: string;
  region: string;
  city: string;
  days: number;
  source: string;
  samples: number;
  updatedAt: Date;
}

export async function listDeliveryTerms(): Promise<AdminDeliveryTerm[]> {
  return db.deliveryTerm.findMany({
    orderBy: [{ region: "asc" }, { city: "asc" }, { carrier: "asc" }],
    select: {
      id: true,
      carrier: true,
      region: true,
      city: true,
      days: true,
      source: true,
      samples: true,
      updatedAt: true,
    },
  });
}

export interface DeliveryTermsPayload {
  terms: AdminDeliveryTerm[];
  regions: string[];
  cities: string[];
}

/** Варианты для автоподстановки: справочник и адреса доставленных заказов. */
async function listDeliveryPlaces(): Promise<{ regions: string[]; cities: string[] }> {
  const [terms, orders] = await Promise.all([
    db.deliveryTerm.findMany({ select: { region: true, city: true } }),
    db.order.findMany({
      where: { delivery: "courier" },
      select: { addressRegion: true, addressCity: true },
    }),
  ]);
  const regions = new Map<string, string>();
  const cities = new Map<string, string>();
  const add = (map: Map<string, string>, value: string) => {
    const trimmed = value.trim();
    if (trimmed && !map.has(trimmed.toLowerCase())) map.set(trimmed.toLowerCase(), trimmed);
  };
  for (const row of terms) {
    add(regions, row.region);
    add(cities, row.city);
  }
  for (const row of orders) {
    add(regions, row.addressRegion);
    add(cities, row.addressCity);
  }
  const sort = (map: Map<string, string>) =>
    [...map.values()].sort((a, b) => a.localeCompare(b, "ru"));
  return { regions: sort(regions), cities: sort(cities) };
}

/** Справочник сроков вместе с вариантами автоподстановки области и города. */
export async function deliveryTermsPayload(): Promise<DeliveryTermsPayload> {
  const [terms, places] = await Promise.all([listDeliveryTerms(), listDeliveryPlaces()]);
  return { terms, ...places };
}
