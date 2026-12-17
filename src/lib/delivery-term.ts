// Предварительный срок доставки в ЛК: вес и габариты посылки,
// станция отправки Яндекса и человекочитаемый срок.

/** Отправление КуклаМаркет: одинаково для всех перевозчиков. */
export const DELIVERY_PARCEL = { weightGrams: 600, dx: 25, dy: 35, dz: 15 } as const;

/** Станция отправки Яндекс Доставки: Москва, ул. Кастанаевская, 32 к 3. */
export const YANDEX_SOURCE_STATION_ID = "ab4ddcb8-1abd-4aac-9277-2e4bd755efeb";

/** База самовывоза: заказ готов в магазине от 3 часов. */
export const PICKUP_TERM = "от 3 часов";

export interface YandexOffer {
  /** Дата готовности заказа в ПВЗ (ISO, UTC) */
  delivery_interval_min?: string;
}

function dayStart(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** «от 6 дней, к 23 декабря»; сегодня/завтра словами; пусто для битой даты. */
export function formatYandexTerm(iso: string, now: Date = new Date()): string {
  if (!iso) return "";
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return "";
  // Календарные дни по локальному времени, а не миллисекунды: DST и UTC-сдвиг
  const days = Math.round((dayStart(target) - dayStart(now)) / 86_400_000);
  if (days <= 0) return "сегодня";
  if (days === 1) return "завтра";
  const date = target.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
  return `от ${days} дней, к ${date}`;
}

export function offerTerm(offer: YandexOffer | undefined, now: Date = new Date()): string {
  return formatYandexTerm(offer?.delivery_interval_min ?? "", now);
}

/** Подпись срока для карточки и формы: самовывоз - всегда база магазина. */
export function addressTermLabel(method: string, deliveryInfo: string): string {
  return method === "pickup" ? PICKUP_TERM : deliveryInfo;
}
