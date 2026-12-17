# Предварительный срок доставки в адресах ЛК — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use the `subagent-driven-development` skill (recommended) or the `executing-plans` skill to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Показывать в ЛК (форма и карточка адреса) предварительный срок доставки по выбранной службе: Яндекс (тихо из виджета), Почта (как уже приходит), самовывоз «от 3 часов».

**Architecture:** Чистые хелперы для текста срока живут в `src/lib/delivery-term.ts`. Виджет Яндекса получает параметры отправления (станция, вес, габариты) и после выбора ПВЗ читает посчитанный виджетом срок из `window.YaDelivery.pointOfferMap`, отдавая его наружу в `onSelect.term`. `account-page.tsx` показывает срок в форме и карточке и сохраняет его в `Address.deliveryInfo` через существующий API.

**Tech Stack:** Next.js App Router, TypeScript strict, React, Vitest (проект `site`), Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-17-delivery-term-estimate-design.md`

## Global Constraints

- Вес отправления для всех перевозчиков: 600 г; габариты: 25x35x15 см.
- Станция отправки Яндекс Доставки: `ab4ddcb8-1abd-4aac-9277-2e4bd755efeb` (Москва, ул. Кастанаевская, 32 к 3).
- Доступа к API Яндекс Доставки нет: не добавлять Bearer-токены и вызовы документированного API.
- Стоимость не сохранять и не показывать — только срок.
- Ozon не трогать.
- Срок для самовывоза — только подпись в ЛК; в API адресов его не отправлять (для `method=pickup` API очищает ПВЗ-поля).
- Внутренние детали виджета могут измениться: любой сбой получения срока = пустая строка, без исключений.
- Новых зависимостей нет. TypeScript strict.
- Тесты: `bun run test:site` (Vitest, проект `site`, `tests/site/**/*.test.ts`). Проверки: `bun run typecheck`, `bun run lint`.

## Review Focus

- **Срок ещё не посчитан в момент выбора точки.** Виджет запрашивает `offers/create` асинхронно; опрос до ~3 с, при неудаче адрес сохраняется без срока и без ошибки.
- **Дата в UTC.** `delivery_interval.min` — UTC-время; вокруг полуночи локальная дата может отличаться на день. Считаем по локальным календарным дням.
- **Смена перевозчика/способа получения после выбора ПВЗ.** Старый срок не должен оставаться в форме и не должен сохраниться к новому перевозчику.
- **Самовывоз.** Подпись «от 3 часов» не уходит в `deliveryInfo` при сохранении.
- **Недоступный `pointOfferMap`.** Если виджет сменил внутренности, срок просто пустой: без падений, без видимой пользователю ошибки; подписи виджета с ценой скрыты CSS.

---

### Task 1: Хелперы срока доставки

**Files:**
- Create: `src/lib/delivery-term.ts`
- Test: `tests/site/delivery-term.test.ts`

**Interfaces:**
- Produces:
  - `DELIVERY_PARCEL: { weightGrams: 600; dx: 25; dy: 35; dz: 15 }` (as const)
  - `YANDEX_SOURCE_STATION_ID: string`
  - `PICKUP_TERM = "от 3 часов"`
  - `interface YandexOffer { delivery_interval_min?: string }`
  - `formatYandexTerm(iso: string, now?: Date): string`
  - `offerTerm(offer: YandexOffer | undefined, now?: Date): string`
  - `addressTermLabel(method: string, deliveryInfo: string): string`

- [ ] **Step 1: Написать падающий тест**

```ts
// tests/site/delivery-term.test.ts
import { describe, expect, it } from "vitest";
import {
  addressTermLabel,
  formatYandexTerm,
  offerTerm,
  PICKUP_TERM,
} from "@/lib/delivery-term";

// Локальные даты: тест не зависит от часового пояса машины
const NOW = new Date(2026, 11, 17, 12, 0); // 17 декабря 2026
const iso = (date: Date) => date.toISOString();

describe("formatYandexTerm", () => {
  it("через 6 дней: от 6 дней и дата", () => {
    expect(formatYandexTerm(iso(new Date(2026, 11, 23, 3)), NOW)).toBe(
      "от 6 дней, к 23 декабря",
    );
  });

  it("сегодня и завтра словами", () => {
    expect(formatYandexTerm(iso(new Date(2026, 11, 17, 23)), NOW)).toBe("сегодня");
    expect(formatYandexTerm(iso(new Date(2026, 11, 18, 10)), NOW)).toBe("завтра");
  });

  it("прошедшая дата не бывает отрицательной", () => {
    expect(formatYandexTerm(iso(new Date(2026, 11, 10)), NOW)).toBe("сегодня");
  });

  it("пустое и битое значение", () => {
    expect(formatYandexTerm("", NOW)).toBe("");
    expect(formatYandexTerm("not-a-date", NOW)).toBe("");
  });
});

describe("offerTerm", () => {
  it("берёт дату из offer", () => {
    expect(
      offerTerm({ delivery_interval_min: iso(new Date(2026, 11, 23, 3)) }, NOW),
    ).toBe("от 6 дней, к 23 декабря");
  });

  it("нет offer или даты - пусто", () => {
    expect(offerTerm(undefined, NOW)).toBe("");
    expect(offerTerm({}, NOW)).toBe("");
  });
});

describe("addressTermLabel", () => {
  it("самовывоз всегда от 3 часов", () => {
    expect(addressTermLabel("pickup", "")).toBe(PICKUP_TERM);
  });

  it("перевозчик показывает сохранённый срок", () => {
    expect(addressTermLabel("carrier", "от 6 дней, к 23 декабря")).toBe(
      "от 6 дней, к 23 декабря",
    );
    expect(addressTermLabel("carrier", "")).toBe("");
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `bun run test:site -- tests/site/delivery-term.test.ts`
Expected: FAIL — не удаётся импортировать `@/lib/delivery-term`.

- [ ] **Step 3: Реализовать `src/lib/delivery-term.ts`**

```ts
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
```

- [ ] **Step 4: Убедиться, что тесты проходят**

Run: `bun run test:site -- tests/site/delivery-term.test.ts`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add src/lib/delivery-term.ts tests/site/delivery-term.test.ts
git commit -m "feat: хелперы предварительного срока доставки"
```

---

### Task 2: Яндекс-виджет отдаёт срок тихо

**Files:**
- Modify: `src/components/shop/yandex-pvz-widget.tsx`

**Interfaces:**
- Consumes: `DELIVERY_PARCEL`, `YANDEX_SOURCE_STATION_ID`, `YandexOffer`, `offerTerm` из Task 1.
- Produces: `YandexPvzWidget` с `onSelect: (point: { id: string; address: string; term: string }) => void` — `term` нужен Task 3.

- [ ] **Step 1: Подключить константы и расширить типы**

В `yandex-pvz-widget.tsx`:

```ts
import {
  DELIVERY_PARCEL,
  offerTerm,
  YANDEX_SOURCE_STATION_ID,
  type YandexOffer,
} from "@/lib/delivery-term";
```

```ts
interface YaDeliveryApi {
  createWidget: (options: {
    containerId: string;
    params: Record<string, unknown>;
  }) => void;
  /** Срок/цена по точке, которые виджет считает сам (offers/create) */
  pointOfferMap?: Record<string, YandexOffer>;
}
```

- [ ] **Step 2: Передать виджету параметры отправления**

В `createWidget({ params })` добавить рядом с `city`/`size`:

```ts
// Без этих параметров виджет не считает срок (hasAllDeliveryCalcParams)
source_platform_station: YANDEX_SOURCE_STATION_ID,
physical_dims_weight_gross: DELIVERY_PARCEL.weightGrams,
physical_dims_dx: DELIVERY_PARCEL.dx,
physical_dims_dy: DELIVERY_PARCEL.dy,
physical_dims_dz: DELIVERY_PARCEL.dz,
delivery_term: 0, // отгрузка в день заказа
delivery_price: () => "", // цена не нужна
```

- [ ] **Step 3: Читать срок после выбора точки**

```ts
// Срок виджет считает асинхронно и кэширует в pointOfferMap:
// опрашиваем до ~3 с; при неудаче - пусто, адрес сохранится без срока.
// shortcut: внутренний API виджета, обновить при смене виджета v2
async function waitForTerm(
  pointId: string,
  timeoutMs = 3000,
  stepMs = 250,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const term = offerTerm(window.YaDelivery?.pointOfferMap?.[pointId]);
    if (term || Date.now() >= deadline) return term;
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
}
```

Изменить сигнатуру: `onSelect: (point: { id: string; address: string; term: string }) => void;`

В обработчике события:

```ts
const handleSelected = (event: Event) => {
  const point = (event as CustomEvent<YandexWidgetPoint>).detail ?? {};
  const id = typeof point.id === "string" ? point.id : "";
  const address = point.address?.full_address ?? "";
  void waitForTerm(id).then((term) => onSelectRef.current({ id, address, term }));
};
```

- [ ] **Step 4: Скрыть подписи виджета**

```tsx
return (
  <div className="yandex-pvz-widget rounded-lg border border-gray-200 bg-white p-1">
    {/* Срок показываем своей строкой в форме, подписи виджета (цена/срок) прячем */}
    <style>{".yandex-pvz-widget .ydw-point-desc{display:none}"}</style>
    <div id={CONTAINER_ID} />
  </div>
);
```

- [ ] **Step 5: Проверить**

Run: `bun run typecheck`
Expected: без ошибок (ошибка про `onSelect` в `account-page.tsx` допустима до Task 3).
Run: `bun run test:site`
Expected: PASS (тесты Task 1 не затронуты).

- [ ] **Step 6: Коммит**

```bash
git add src/components/shop/yandex-pvz-widget.tsx
git commit -m "feat: срок доставки Яндекса тихо из виджета ПВЗ"
```

---

### Task 3: Показ срока в адресах ЛК

**Files:**
- Modify: `src/components/shop/account-page.tsx` (карточка адреса ~строка 224, форма: select «Способ получения» ~строка 1982, обработчик Яндекса ~строка 2066)

**Interfaces:**
- Consumes: `addressTermLabel` (Task 1), `term` из `YandexPvzWidget.onSelect` (Task 2).

- [ ] **Step 1: Карточка адреса**

В `AddressCard` перед `return`:

```ts
const term = addressTermLabel(address.method, address.deliveryInfo);
```

Строку 224 заменить на:

```tsx
{term ? ` · ${term}` : ""}
```

И добавить импорт: `import { addressTermLabel } from "@/lib/delivery-term";`

- [ ] **Step 2: Срок в форме под выбором способа**

После `AddressField` с `id="address-method"`:

```tsx
{addressTermLabel(addressMethod, addressDeliveryInfo) ? (
  <p className="-mt-2 text-sm text-gray-600">
    Предварительный срок доставки: {addressTermLabel(addressMethod, addressDeliveryInfo)}
  </p>
) : null}
```

- [ ] **Step 3: Сбрасывать устаревший срок при смене службы**

В `onChange` селекта «Способ получения», сразу после `setAddressMethod`/`setAddressCarrier`:

```ts
setAddressDeliveryInfo(""); // срок старой службы к новой не относится
```

- [ ] **Step 4: Забирать срок из Яндекса**

В `onSelect` у `YandexPvzWidget` после `setAddressPointId(point.id);`:

```ts
// Всегда перезаписываем: срок относится к выбранной точке, а не к прошлой
setAddressDeliveryInfo(point.term);
```

- [ ] **Step 5: Проверить**

Run: `bun run typecheck` — без ошибок.
Run: `bun run test:site` — PASS.
Run: `bun run lint` — без новых замечаний.

Ручная проверка (если доступен браузер): ЛК → Адреса → Добавить адрес → «Яндекс Доставка» → «Выбрать на карте» → выбрать ПВЗ → под формой появился «Предварительный срок доставки: от N дней, к …», подписи цены в виджете не видны; сохранить адрес и увидеть срок в карточке.

- [ ] **Step 6: Коммит**

```bash
git add src/components/shop/account-page.tsx
git commit -m "feat: предварительный срок доставки в адресах ЛК"
```
