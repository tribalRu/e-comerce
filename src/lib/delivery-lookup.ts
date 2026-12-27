// Срок доставки для адреса/индекса гостя: нормализация входа, разрешение
// индекса в город (Геокодер) и выбор срока из справочника orders.

import { formatDaysTerm } from "@/lib/delivery-term";
import { lookupDeliveryTerms, OrdersUnavailableError } from "@/lib/orders-client";
import { geocodeYandexAddress } from "@/lib/yandex-geocoder";

const CARRIERS = ["post", "yandex", "ozon"] as const;
const POSTAL_RE = /^\d{6}$/;

export interface DeliveryMethodTerm {
  carrier: string;
  days: number;
}

export interface DeliveryTermLookupResult {
  found: boolean;
  /** Минимальный срок среди найденных ТК (для прежних клиентов) */
  days?: number;
  region?: string;
  city?: string;
  /** Сроки по каждой ТК: у одного города они могут отличаться */
  terms?: DeliveryMethodTerm[];
}

/** Место для поиска в справочнике: город как есть или индекс через Геокодер. */
async function resolvePlace(
  query: string,
): Promise<{ city: string; region: string } | null> {
  if (!POSTAL_RE.test(query)) return { city: query, region: "" };
  if (!process.env.YANDEX_GEOCODER_API_KEY) return null;
  try {
    const result = await geocodeYandexAddress(query);
    if (!result?.city) return null;
    return { city: result.city, region: result.region };
  } catch {
    return null;
  }
}

/** Найти сроки в справочнике по индексу или городу (по каждой ТК). */
export async function lookupDeliveryTerm(input: {
  q: string;
  carrier?: string;
}): Promise<DeliveryTermLookupResult> {
  const query = input.q.trim();
  if (query.length < 2) return { found: false };
  const place = await resolvePlace(query);
  if (!place) return { found: false };

  const carrier =
    input.carrier && (CARRIERS as readonly string[]).includes(input.carrier)
      ? input.carrier
      : undefined;
  try {
    const terms = await lookupDeliveryTerms({
      city: place.city,
      region: place.region || undefined,
      carrier,
    });
    if (terms.length === 0) return { found: false };

    // Один срок на ТК: если совпало несколько регионов, берём минимальный
    const byCarrier = new Map<string, number>();
    for (const row of terms) {
      const current = byCarrier.get(row.carrier);
      if (current === undefined || row.days < current) byCarrier.set(row.carrier, row.days);
    }
    const methodTerms = [...byCarrier.entries()]
      .sort(
        ([a], [b]) =>
          (CARRIERS as readonly string[]).indexOf(a) -
          (CARRIERS as readonly string[]).indexOf(b),
      )
      .map(([method, days]) => ({ carrier: method, days }));
    const bestDays = Math.min(...methodTerms.map((row) => row.days));
    return {
      found: true,
      days: bestDays,
      terms: methodTerms,
      region: place.region || terms[0].region,
      city: place.city,
    };
  } catch (error) {
    if (error instanceof OrdersUnavailableError) return { found: false };
    throw error;
  }
}

/** Готовый `deliveryInfo` для сохранения в адресе/заказе (пусто, если срок не найден). */
export async function lookupDeliveryInfo(input: {
  carrier?: string;
  city?: string;
  region?: string;
  postalCode?: string;
}): Promise<string> {
  if (!input.carrier || !(CARRIERS as readonly string[]).includes(input.carrier)) return "";
  const city = (input.city ?? "").trim();
  const postalCode = (input.postalCode ?? "").trim();
  const q = city || postalCode;
  if (!q) return "";
  const result = await lookupDeliveryTerm({ q, carrier: input.carrier });
  return result.found && result.days !== undefined ? formatDaysTerm(result.days) : "";
}
