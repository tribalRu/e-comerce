"use client";

// Строки срока доставки ТК: «Доставка США → Россия» (заглушка 3-6 нед до
// «Управления закупками») и «Доставка по России» (расчёт ТК по адресу).

import {
  addressTermLabel,
  deliveryTermRows,
  formatUsRussiaDeliveryWeeks,
  RUSSIA_DELIVERY_FALLBACK,
  RUSSIA_DELIVERY_LABEL,
  RUSSIA_DELIVERY_SHORT_LABEL,
  US_RUSSIA_DELIVERY_LABEL,
  US_RUSSIA_DELIVERY_SHORT_LABEL,
  type UsRussiaDeliveryWeeks,
} from "@/lib/delivery-term";
import { cn } from "@/lib/utils";
import { CARRIER_LABELS } from "./delivery-logo";

export interface DeliveryMethodTerms {
  carrier: string;
  deliveryInfo: string;
}

export function DeliveryTermRows({
  deliveryInfo,
  carrier,
  methods,
  weeks,
  showUs = true,
  short = false,
  className,
}: {
  deliveryInfo: string;
  /** Один известный перевозчик: строка срока подписывается его названием */
  carrier?: string;
  /** Сроки по разным ТК для одного города (у каждой ТК свой срок) */
  methods?: DeliveryMethodTerms[];
  /** Мин-макс недель США → Россия; по умолчанию заглушка из delivery-term */
  weeks?: UsRussiaDeliveryWeeks;
  /** Строка США → Россия только у позиций «Под заказ» */
  showUs?: boolean;
  /** Короткие подписи «США → Россия» / «По России», если слово «Доставка» уже есть */
  short?: boolean;
  className?: string;
}) {
  const methodList =
    methods && methods.length > 0
      ? methods
      : carrier
        ? [{ carrier, deliveryInfo }]
        : [];

  if (methodList.length > 0) {
    const usTerm = showUs ? formatUsRussiaDeliveryWeeks(weeks) : "";
    const usLabel = short ? US_RUSSIA_DELIVERY_SHORT_LABEL : US_RUSSIA_DELIVERY_LABEL;
    const russiaLabel = short ? RUSSIA_DELIVERY_SHORT_LABEL : RUSSIA_DELIVERY_LABEL;
    return (
      <span className={cn("block space-y-0.5", className)}>
        {usTerm ? (
          <span className="block text-emerald-600">
            {usLabel}: <span className="font-semibold">{usTerm}</span>
          </span>
        ) : null}
        {methodList.map((method, index) => {
          const term = addressTermLabel("carrier", method.deliveryInfo);
          const label = CARRIER_LABELS[method.carrier] ?? russiaLabel;
          return (
            <span
              key={`${method.carrier}-${index}`}
              className={cn("block", term ? "text-emerald-600" : "text-gray-500")}
            >
              {label}: <span className="font-semibold">{term || RUSSIA_DELIVERY_FALLBACK}</span>
            </span>
          );
        })}
      </span>
    );
  }

  return (
    <span className={cn("block space-y-0.5", className)}>
      {deliveryTermRows(deliveryInfo, weeks, showUs, short).map((row) => (
        <span
          key={row.label}
          className={cn("block", row.known ? "text-emerald-600" : "text-gray-500")}
        >
          {row.label}: <span className="font-semibold">{row.term}</span>
        </span>
      ))}
    </span>
  );
}
