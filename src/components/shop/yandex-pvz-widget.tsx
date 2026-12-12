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
  onSelect: (point: { id: string; address: string }) => void;
}) {
  // Колбэк в ref: пересоздание виджета из-за нового inline-обработчика не нужно
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    let cancelled = false;

    const start = () => {
      if (cancelled || !window.YaDelivery) return;
      window.YaDelivery.createWidget({
        containerId: CONTAINER_ID,
        params: {
          city,
          size: { height: "420px", width: "100%" },
          show_select_button: true,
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
      onSelectRef.current({
        id: typeof point.id === "string" ? point.id : "",
        address: point.address?.full_address ?? "",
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
    <div className="rounded-lg border border-gray-200 bg-white p-1">
      <div id={CONTAINER_ID} />
    </div>
  );
}
