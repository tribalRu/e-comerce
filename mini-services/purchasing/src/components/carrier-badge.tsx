// Логотип-бейдж транспортной компании: значок перевозчика для кнопки
// «Доставка» и модалки отслеживания. Для неопознанной ТК — иконка грузовика.

import { Truck } from "lucide-react";
import { cn } from "@/lib/utils";

interface CarrierBrand {
  mark: string;
  background: string;
  color: string;
}

const CARRIER_BRANDS: Record<string, CarrierBrand> = {
  UPS: { mark: "UPS", background: "#644117", color: "#FFD100" },
  FedEx: { mark: "FedEx", background: "#4D148C", color: "#FFFFFF" },
  USPS: { mark: "USPS", background: "#004B87", color: "#FFFFFF" },
  DHL: { mark: "DHL", background: "#FFCC00", color: "#D40511" },
  "Amazon Logistics": { mark: "AMZN", background: "#232F3E", color: "#FF9900" },
  "Walmart WFS": { mark: "WFS", background: "#0071CE", color: "#FFFFFF" },
  "Target Local Delivery": { mark: "TLMD", background: "#CC0000", color: "#FFFFFF" },
  OnTrac: { mark: "OT", background: "#5B2C83", color: "#FFFFFF" },
  Evri: { mark: "Evri", background: "#007A87", color: "#FFFFFF" },
  "Royal Mail": { mark: "RM", background: "#E30613", color: "#FFFFFF" },
  Veho: { mark: "VH", background: "#1F5BC4", color: "#FFFFFF" },
};

export function carrierBrand(carrier: string): CarrierBrand | null {
  return CARRIER_BRANDS[carrier.trim()] ?? null;
}

/** Компактный логотип-бейдж перевозчика (null, если ТК неизвестна). */
export function CarrierBadge({
  carrier,
  className,
}: {
  carrier: string;
  className?: string;
}) {
  const brand = carrierBrand(carrier);
  if (!brand) return null;
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-md px-1.5 text-[10px] font-bold uppercase leading-none",
        className,
      )}
      style={{ backgroundColor: brand.background, color: brand.color }}
      aria-hidden="true"
    >
      {brand.mark}
    </span>
  );
}

/** Содержимое кнопки «Доставка»: логотип ТК, если определилась, иначе грузовик. */
export function CarrierButtonIcon({ carrier }: { carrier: string }) {
  const brand = carrierBrand(carrier);
  if (brand) {
    return (
      <span
        className="inline-flex h-full items-center rounded-md px-1.5 text-[10px] font-bold uppercase leading-none"
        style={{ backgroundColor: brand.background, color: brand.color }}
        aria-hidden="true"
      >
        {brand.mark}
      </span>
    );
  }
  return <Truck className="size-3.5" aria-hidden="true" />;
}
