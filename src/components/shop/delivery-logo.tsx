// Логотипы способов получения: самовывоз и перевозчики.
import Image from "next/image";

export type DeliveryLogoKind = "pickup" | "post" | "yandex" | "ozon";

const LOGO_SRC: Record<DeliveryLogoKind, string> = {
  pickup: "/icons/delivery-pick-up.svg",
  post: "/icons/delivery-russian-post.svg",
  yandex: "/icons/delivery-yandex_icon.svg",
  ozon: "/icons/delivery-ozon.svg",
};

export const CARRIER_LABELS: Record<string, string> = {
  post: "Почта России",
  yandex: "Яндекс Доставка",
  ozon: "OZON Доставка",
};

export function isCarrierLogoKind(
  value: string,
): value is "post" | "yandex" | "ozon" {
  return value === "post" || value === "yandex" || value === "ozon";
}

export function DeliveryLogo({
  kind,
  className = "size-5",
}: {
  kind: DeliveryLogoKind;
  className?: string;
}) {
  return (
    <Image
      src={LOGO_SRC[kind]}
      alt=""
      width={24}
      height={24}
      unoptimized
      aria-hidden="true"
      className={`shrink-0 object-contain ${className}`}
    />
  );
}
