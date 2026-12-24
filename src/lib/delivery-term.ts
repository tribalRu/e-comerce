// Предварительный срок доставки в ЛК: вес и габариты посылки,
// станция отправки Яндекса и человекочитаемый срок.

/** Отправление КуклаМаркет: одинаково для всех перевозчиков. */
export const DELIVERY_PARCEL = { weightGrams: 600, dx: 25, dy: 35, dz: 15 } as const;

/** Станция отправки Яндекс Доставки: Москва, ул. Кастанаевская, 32 к 3. */
export const YANDEX_SOURCE_STATION_ID = "ab4ddcb8-1abd-4aac-9277-2e4bd755efeb";

/** База самовывоза: заказ готов в магазине от 3 часов. */
export const PICKUP_TERM = "от 3 часов";

/** Подписи двух составляющих доставки ТК. */
export const US_RUSSIA_DELIVERY_LABEL = "Доставка США → Россия";
export const RUSSIA_DELIVERY_LABEL = "Доставка по России";
export const US_RUSSIA_DELIVERY_SHORT_LABEL = "США → Россия";
export const RUSSIA_DELIVERY_SHORT_LABEL = "По России";
export const RUSSIA_DELIVERY_FALLBACK = "После оформления заказа";

/** Срок доставки США → Россия в неделях: позже приходит из «Управления закупками». */
export interface UsRussiaDeliveryWeeks {
  min: number;
  max: number;
}

// Заглушка до интеграции с модулем закупок: реальные мин-макс недели подставит он.
export const US_RUSSIA_DELIVERY_WEEKS: UsRussiaDeliveryWeeks = { min: 3, max: 6 };

/** «3-6 нед» (или «5 нед», если мин = макс); пусто для некорректных значений. */
export function formatUsRussiaDeliveryWeeks(
  weeks: UsRussiaDeliveryWeeks = US_RUSSIA_DELIVERY_WEEKS,
): string {
  const { min, max } = weeks;
  if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max <= 0 || min > max) {
    return "";
  }
  return min === max ? `${min} нед` : `${min}-${max} нед`;
}

export interface DeliveryTermRow {
  label: string;
  term: string;
  /** false — срок по России ещё не рассчитан (показываем фолбэк серым) */
  known: boolean;
}

/** Строки срока доставки ТК: США → Россия (мин-макс недель) и по России (расчёт ТК). */
export function deliveryTermRows(
  deliveryInfo: string,
  weeks: UsRussiaDeliveryWeeks = US_RUSSIA_DELIVERY_WEEKS,
  showUs = true,
  short = false,
  now: Date = new Date(),
): DeliveryTermRow[] {
  const usTerm = showUs ? formatUsRussiaDeliveryWeeks(weeks) : "";
  const russiaTerm = addressTermLabel("carrier", deliveryInfo, now);
  const rows: DeliveryTermRow[] = [];
  if (usTerm) {
    rows.push({
      label: short ? US_RUSSIA_DELIVERY_SHORT_LABEL : US_RUSSIA_DELIVERY_LABEL,
      term: usTerm,
      known: true,
    });
  }
  rows.push({
    label: short ? RUSSIA_DELIVERY_SHORT_LABEL : RUSSIA_DELIVERY_LABEL,
    term: russiaTerm || RUSSIA_DELIVERY_FALLBACK,
    known: Boolean(russiaTerm),
  });
  return rows;
}

export type AddressMethod = "pickup" | "carrier";

export interface YandexOffer {
  /** Дата готовности заказа в ПВЗ (ISO, UTC) */
  delivery_interval_min?: string;
}

/**
 * Количество календарных дней от now до даты готовности из виджета.
 * Виджет отдаёт абсолютную дату на момент выбора точки; дальше храним
 * длительность, чтобы срок не «замерзал» на дате выбора.
 */
export function yandexDeliveryDays(iso: string, now: Date = new Date()): number | null {
  if (!iso) return null;
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return null;
  const targetDay = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((targetDay - today) / 86_400_000);
}

/** «4 дня» / «6 дней» / «1 день»; 0 — «сегодня», отрицательные — пусто. */
export function formatDaysTerm(days: number): string {
  if (!Number.isFinite(days) || days < 0) return "";
  const n = Math.trunc(days);
  if (n === 0) return "сегодня";
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word =
    mod10 === 1 && mod100 !== 11
      ? "день"
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? "дня"
        : "дней";
  return `${n} ${word}`;
}

export function offerTerm(offer: YandexOffer | undefined, now: Date = new Date()): string {
  const days = yandexDeliveryDays(offer?.delivery_interval_min ?? "", now);
  return days === null ? "" : formatDaysTerm(days);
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

/** «к 26 декабря»: дата готовности = сегодня + длительность доставки. */
export function formatArrivalDate(days: number, now: Date = new Date()): string {
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return `к ${target.toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}`;
}

/** Обратно к длительности из сохранённого «4 дня» / «сегодня». */
export function parseDaysTerm(text: string): number | null {
  if (text === "сегодня") return 0;
  const match = /^(\d+)\s+(день|дня|дней)$/.exec(text.trim());
  return match ? Number(match[1]) : null;
}

/** Подпись срока для карточки и формы: самовывоз - всегда база магазина. */
export function addressTermLabel(
  method: AddressMethod,
  deliveryInfo: string,
  now: Date = new Date(),
): string {
  if (method === "pickup") return PICKUP_TERM;
  const days = parseDaysTerm(deliveryInfo);
  return days === null ? "" : formatArrivalDate(days, now);
}

/** Готовая подпись срока: «Прибудет к 26 декабря» / «Готово к выдаче от 3 часов». */
export function termHeadline(
  method: AddressMethod,
  deliveryInfo: string,
  now: Date = new Date(),
): string {
  const term = addressTermLabel(method, deliveryInfo, now);
  if (!term) return "";
  return method === "pickup" ? `Готово к выдаче ${term}` : `Прибудет ${term}`;
}
