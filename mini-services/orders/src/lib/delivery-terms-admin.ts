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
