"use client";

// Адреса покупателя и срок доставки основного адреса: подпись под способом
// получения в корзине, карточке товара и миниатюрах каталога. У самовывоза
// срок всегда известен (магазин).

import { useEffect, useState } from "react";

export interface CustomerAddress {
  postalCode: string;
  deliveryInfo: string;
  /** Части адреса для подписи «индекс, область/город» */
  region?: string;
  city?: string;
  isDefault?: boolean;
}

// Один общий запрос на всю страницу: миниатюр каталога много, и каждая не должна
// ходить в /api/account/addresses заново.
// shortcut: адреса кешируются на время загрузки страницы, после смены адреса
// нужен перезаход; когда появится живое обновление адресов - подписаться на него.
let addressesPromise: Promise<CustomerAddress[]> | null = null;

/** Сброс общего кэша адресов после правки/удаления в ЛК. */
export function invalidateCustomerAddresses(): void {
  addressesPromise = null;
}

/** Список адресов покупателя (пустой для гостя). */
export function loadCustomerAddresses(): Promise<CustomerAddress[]> {
  addressesPromise ??= fetch("/api/account/addresses", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
    .then((data: { addresses: CustomerAddress[] }) => data.addresses ?? [])
    .catch(() => []);
  return addressesPromise;
}

/** Адрес по умолчанию: основной, иначе первый; единственный считается основным. */
export function defaultCustomerAddress(
  addresses: CustomerAddress[],
): CustomerAddress | null {
  return addresses.find((address) => address.isDefault) ?? addresses[0] ?? null;
}

/** `deliveryInfo` адреса по умолчанию (виджет ТК записал его при сохранении). */
export function useDefaultDeliveryInfo(): string {
  const [deliveryInfo, setDeliveryInfo] = useState("");
  useEffect(() => {
    let alive = true;
    void loadCustomerAddresses().then((addresses) => {
      if (alive) setDeliveryInfo(defaultCustomerAddress(addresses)?.deliveryInfo ?? "");
    });
    return () => {
      alive = false;
    };
  }, []);
  return deliveryInfo;
}
