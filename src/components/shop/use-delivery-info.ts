"use client";

// Срок доставки основного адреса покупателя: подпись под способом получения
// в корзине и карточке товара. У самовывоза срок всегда известен (магазин).

import { useEffect, useState } from "react";

/**
 * `deliveryInfo` адреса по умолчанию (виджет ТК записал его при сохранении).
 * Основной адрес важнее первого в списке; единственный адрес считается основным.
 */
export function useDefaultDeliveryInfo(): string {
  const [deliveryInfo, setDeliveryInfo] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/account/addresses", { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { addresses: { deliveryInfo: string; isDefault?: boolean }[] }) => {
        const preferred =
          data.addresses?.find((address) => address.isDefault) ?? data.addresses?.[0];
        if (preferred?.deliveryInfo) setDeliveryInfo(preferred.deliveryInfo);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return deliveryInfo;
}
