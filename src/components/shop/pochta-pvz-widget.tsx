"use client";

// Виджет выбора отделения Почты России.
//
// Официальный виджет: https://widget.pochta.ru/map/widget/widget.js,
// глобальная функция ecomStartWidget({ id, containerId, callbackFunction }).
// id аккаунта виджета приходит пропсом (64270 у магазина).
//
// При подтверждении адреса виджет вызывает callbackFunction с данными
// отделения (документация ЕКОМ): id, indexTo, regionTo, cityTo, addressTo,
// pvzType, cashOfDelivery (стоимость доставки в копейках) и др.

import { useEffect, useRef } from "react";

const SCRIPT_SRC = "https://widget.pochta.ru/map/widget/widget.js";
const CONTAINER_ID = "pochta-pvz-widget";

interface EcomWidgetOptions {
  id: number;
  containerId: string;
  callbackFunction: (data: unknown) => void;
}

declare global {
  interface Window {
    ecomStartWidget?: (options: EcomWidgetOptions) => void;
  }
}

export interface PochtaPoint {
  /** id отделения Почты */
  id: string;
  /** Полный адрес отделения для заказа */
  address: string;
  /** Почтовый индекс отделения */
  index: string;
  /** Регион и город: виджет отдаёт их отдельными полями */
  region: string;
  city: string;
  /** Срок доставки в человекочитаемом виде (для корзины и шапки) */
  deliveryInfo: string;
}

/** Срок доставки из deliveryDescription: текст описания или диапазон дней. */
function deliveryText(value: unknown): string {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const description = typeof record.description === "string" ? record.description.trim() : "";
  if (description) return description.slice(0, 200);
  const values = typeof record.values === "object" && record.values !== null ? (record.values as Record<string, unknown>) : {};
  const min = Number(values.deliveryMin);
  const max = Number(values.deliveryMax);
  if (!Number.isFinite(min) || !Number.isFinite(max)) return "";
  return `от ${min} до ${max} ${max === 1 ? "дня" : "дней"}`;
}

/** Поля подтверждённого отделения из callbackFunction виджета. */
export function normalizePochtaPoint(data: unknown): PochtaPoint {
  const record =
    typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
  const text = (key: string): string => {
    const value = record[key];
    if (typeof value === "string") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return "";
  };

  const id = text("id") || text("indexTo");
  const index = text("indexTo");
  const region = text("regionTo");
  const city = text("cityTo");
  const street = text("addressTo");

  const address =
    [region, city, street].filter(Boolean).join(", ") +
    (index ? `${region || city || street ? " " : ""}(индекс ${index})` : "");

  return {
    id,
    address: address.trim(),
    index,
    region,
    city,
    deliveryInfo: deliveryText(record.deliveryDescription),
  };
}

export function PochtaPvzWidget({
  widgetId,
  onSelect,
}: {
  /** id аккаунта виджета Почты (из настроек магазина) */
  widgetId: number;
  onSelect: (point: PochtaPoint) => void;
}) {
  // Колбэк в ref: пересоздание виджета из-за нового inline-обработчика не нужно
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    let cancelled = false;

    const start = () => {
      if (cancelled || !window.ecomStartWidget) return;
      window.ecomStartWidget({
        id: widgetId,
        containerId: CONTAINER_ID,
        callbackFunction: (data: unknown) => {
          onSelectRef.current(normalizePochtaPoint(data));
        },
      });
    };

    if (window.ecomStartWidget) {
      start();
    }

    if (!document.querySelector(`script[src="${SCRIPT_SRC}"]`)) {
      const script = document.createElement("script");
      script.src = SCRIPT_SRC;
      script.async = true;
      script.onload = start;
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
    };
  }, [widgetId]);

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
      <div id={CONTAINER_ID} style={{ height: 420 }} />
    </div>
  );
}
