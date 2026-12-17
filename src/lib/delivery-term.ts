// Предварительный срок доставки в ЛК: вес и габариты посылки,
// станция отправки Яндекса и человекочитаемый срок.

/** Отправление КуклаМаркет: одинаково для всех перевозчиков. */
export const DELIVERY_PARCEL = { weightGrams: 600, dx: 25, dy: 35, dz: 15 } as const;

/** Станция отправки Яндекс Доставки: Москва, ул. Кастанаевская, 32 к 3. */
export const YANDEX_SOURCE_STATION_ID = "ab4ddcb8-1abd-4aac-9277-2e4bd755efeb";

/** База самовывоза: заказ готов в магазине от 3 часов. */
export const PICKUP_TERM = "от 3 часов";

export type AddressMethod = "pickup" | "carrier";

export interface YandexOffer {
  /** Дата готовности заказа в ПВЗ (ISO, UTC) */
  delivery_interval_min?: string;
}

/**
 * Абсолютная дата «к 23 декабря»: относительное «от N дней» со временем
 * врало бы, поэтому в адресе храним именно дату.
 */
export function formatYandexTerm(iso: string): string {
  if (!iso) return "";
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return "";
  return `к ${target.toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}`;
}

export function offerTerm(offer: YandexOffer | undefined): string {
  return formatYandexTerm(offer?.delivery_interval_min ?? "");
}

/** Опрос кэша виджета: срок считается асинхронно, ждём до ~3 с. */
export async function waitForTerm(
  getOffer: () => YandexOffer | undefined,
  timeoutMs = 3000,
  stepMs = 250,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const term = offerTerm(getOffer());
    if (term || Date.now() >= deadline) return term;
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
}

/** Подпись срока для карточки и формы: самовывоз - всегда база магазина. */
export function addressTermLabel(method: AddressMethod, deliveryInfo: string): string {
  return method === "pickup" ? PICKUP_TERM : deliveryInfo;
}

/** Готовая подпись срока: «Прибудет к 23 декабря» / «Готово к выдаче от 3 часов». */
export function termHeadline(method: AddressMethod, deliveryInfo: string): string {
  const term = addressTermLabel(method, deliveryInfo);
  if (!term) return "";
  return method === "pickup" ? `Готово к выдаче ${term}` : `Прибудет ${term}`;
}
