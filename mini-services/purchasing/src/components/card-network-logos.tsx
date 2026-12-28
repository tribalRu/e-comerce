// Небольшие SVG-логотипы Visa и MasterCard для формы и таблицы платежей.

import type { CardNetwork } from "@/lib/purchase-ui";

export function CardNetworkLogo({
  network,
  className,
}: {
  network: CardNetwork | string;
  className?: string;
}) {
  if (network === "visa") {
    return (
      <svg
        viewBox="0 0 76 32"
        className={className}
        role="img"
        aria-label="Visa"
      >
        <rect
          x="0.75"
          y="0.75"
          width="74.5"
          height="30.5"
          rx="5"
          className="fill-white stroke-gray-200 dark:stroke-white/20"
          strokeWidth="1.5"
        />
        <text
          x="38"
          y="23"
          textAnchor="middle"
          fontFamily="Arial, Helvetica, sans-serif"
          fontSize="19"
          fontStyle="italic"
          fontWeight="800"
          letterSpacing="-0.5"
          fill="#1A1F71"
        >
          VISA
        </text>
      </svg>
    );
  }
  if (network === "mastercard") {
    return (
      <svg
        viewBox="0 0 76 32"
        className={className}
        role="img"
        aria-label="MasterCard"
      >
        <rect
          x="0.75"
          y="0.75"
          width="74.5"
          height="30.5"
          rx="5"
          className="fill-white stroke-gray-200 dark:stroke-white/20"
          strokeWidth="1.5"
        />
        <circle cx="29" cy="13" r="8.5" fill="#EB001B" />
        <circle cx="47" cy="13" r="8.5" fill="#F79E1B" fillOpacity="0.9" />
        <circle cx="38" cy="13" r="4" fill="#FF5F00" fillOpacity="0.75" />
        <text
          x="38"
          y="28.5"
          textAnchor="middle"
          fontFamily="Arial, Helvetica, sans-serif"
          fontSize="6.5"
          fontWeight="700"
          fill="#111827"
        >
          mastercard
        </text>
      </svg>
    );
  }
  return null;
}
