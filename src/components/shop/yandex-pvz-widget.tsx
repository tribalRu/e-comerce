"use client";

// Виджет выбора ПВЗ/терминала Яндекс Доставки.
//
// Берёт официальный виджет (widget-pvz.dostavka.yandex.net) и отдаёт выбранную
// точку наружу: id отделения и полный адрес. Показываем только пункты Яндекс
// Маркета (operator market_l4g) — 5Post и других операторов не выводим.
//
// Скрипт подключается один раз; контейнер и слушатель события
// YaNddWidgetPointSelected живут в этом компоненте и убираются при размонтировании.

import { useEffect, useRef } from "react";
import {
  DELIVERY_PARCEL,
  offerTerm,
  YANDEX_SOURCE_STATION_ID,
  type YandexOffer,
} from "@/lib/delivery-term";

const SCRIPT_SRC = "https://widget-pvz.dostavka.yandex.net/widget.js?v=2";
const CONTAINER_ID = "yandex-pvz-widget";

interface YandexWidgetPoint {
  id?: string;
  address?: { full_address?: string };
}

interface YaDeliveryApi {
  createWidget: (options: {
    containerId: string;
    params: Record<string, unknown>;
  }) => void;
  /** Срок/цена по точке, которые виджет считает сам (offers/create) */
  pointOfferMap?: Record<string, YandexOffer>;
}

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

declare global {
  interface Window {
    YaDelivery?: YaDeliveryApi;
  }
}

export function YandexPvzWidget({
  city = "Москва",
  onSelect,
}: {
  /** Город, для которого показываются пункты выдачи */
  city?: string;
  onSelect: (point: { id: string; address: string; term: string }) => void;
}) {
  // Колбэк в ref: пересоздание виджета из-за нового inline-обработчика не нужно
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    let cancelled = false;
    // Только последний выбор применяется к форме: ответ опроса асинхронный
    let selection = 0;

    const start = () => {
      if (cancelled || !window.YaDelivery) return;
      window.YaDelivery.createWidget({
        containerId: CONTAINER_ID,
        params: {
          city,
          size: { height: "420px", width: "100%" },
          show_select_button: true,
          // Без этих параметров виджет не считает срок (hasAllDeliveryCalcParams)
          source_platform_station: YANDEX_SOURCE_STATION_ID,
          physical_dims_weight_gross: DELIVERY_PARCEL.weightGrams,
          physical_dims_dx: DELIVERY_PARCEL.dx,
          physical_dims_dy: DELIVERY_PARCEL.dy,
          physical_dims_dz: DELIVERY_PARCEL.dz,
          delivery_term: 0, // отгрузка в день заказа
          delivery_price: () => "", // цена не нужна
          filter: {
            // ПВЗ и терминалы, только оператор Яндекса (5Post пока нет)
            type: ["pickup_point", "terminal"],
            operator_ids: ["market_l4g"],
          },
        },
      });
    };

    if (window.YaDelivery) {
      start();
    } else {
      document.addEventListener("YaNddWidgetLoad", start);
    }

    if (!document.querySelector(`script[src="${SCRIPT_SRC}"]`)) {
      const script = document.createElement("script");
      script.src = SCRIPT_SRC;
      script.async = true;
      document.head.appendChild(script);
    }

    const handleSelected = (event: Event) => {
      const point = (event as CustomEvent<YandexWidgetPoint>).detail ?? {};
      const id = typeof point.id === "string" ? point.id : "";
      const address = point.address?.full_address ?? "";
      const current = ++selection;
      void waitForTerm(id).then((term) => {
        // Модалка закрыта, служба сменена или выбрана другая точка - ответ устарел
        if (!cancelled && current === selection) {
          onSelectRef.current({ id, address, term });
        }
      });
    };
    document.addEventListener("YaNddWidgetPointSelected", handleSelected);

    return () => {
      cancelled = true;
      document.removeEventListener("YaNddWidgetLoad", start);
      document.removeEventListener("YaNddWidgetPointSelected", handleSelected);
    };
  }, [city]);

  return (
    <div className="yandex-pvz-widget rounded-lg border border-gray-200 bg-white p-1">
      {/* Срок показываем своей строкой в форме, подписи виджета (цена/срок) прячем */}
      <style>{".yandex-pvz-widget .ydw-point-desc{display:none}"}</style>
      <div id={CONTAINER_ID} />
    </div>
  );
}
