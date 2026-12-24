"use client";

// Строки срока доставки ТК: «Доставка США → Россия» (заглушка 3-6 нед до
// «Управления закупками») и «Доставка по России» (расчёт ТК по адресу).

import { deliveryTermRows, type UsRussiaDeliveryWeeks } from "@/lib/delivery-term";
import { cn } from "@/lib/utils";

export function DeliveryTermRows({
  deliveryInfo,
  weeks,
  showUs = true,
  className,
}: {
  deliveryInfo: string;
  /** Мин-макс недель США → Россия; по умолчанию заглушка из delivery-term */
  weeks?: UsRussiaDeliveryWeeks;
  /** Строка США → Россия только у позиций «Под заказ» */
  showUs?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("block space-y-0.5", className)}>
      {deliveryTermRows(deliveryInfo, weeks, showUs).map((row) => (
        <span key={row.label} className="block">
          {row.label}:{" "}
          <span className={row.known ? "font-semibold text-emerald-600" : "text-gray-500"}>
            {row.term}
          </span>
        </span>
      ))}
    </span>
  );
}
