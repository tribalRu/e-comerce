"use client";

// Срок доставки основного адреса покупателя: подпись под способом получения
// в корзине, карточке товара и миниатюрах каталога. У самовывоза срок всегда
// известен (магазин).

import { useEffect, useState } from "react";

// Один общий запрос на всю страницу: миниатюр каталога много, и каждая не должна
// ходить в /api/account/addresses заново.
// shortcut: срок кешируется на время загрузки страницы, после смены адреса нужен
// перезаход; когда появится живое обновление адресов - подписаться на него.
let defaultDeliveryInfo: Promise<string> | null = null;

function loadDefaultDeliveryInfo(): Promise<string> {
  defaultDeliveryInfo ??= fetch("/api/account/addresses", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
    .then((data: { addresses: { deliveryInfo: string; isDefault?: boolean }[] }) => {
      const preferred =
        data.addresses?.find((address) => address.isDefault) ?? data.addresses?.[0];
      return preferred?.deliveryInfo ?? "";
    })
    .catch(() => "");
  return defaultDeliveryInfo;
}

/**
 * `deliveryInfo` адреса по умолчанию (виджет ТК записал его при сохранении).
 * Основной адрес важнее первого в списке; единственный адрес считается основным.
 */
export function useDefaultDeliveryInfo(): string {
  const [deliveryInfo, setDeliveryInfo] = useState("");
  useEffect(() => {
    let alive = true;
    void loadDefaultDeliveryInfo().then((info) => {
      if (alive) setDeliveryInfo(info);
    });
    return () => {
      alive = false;
    };
  }, []);
  return deliveryInfo;
}
