// Небольшие SVG-логотипы типов платёжных инструментов:
// Visa, MasterCard, UnionPay, PayPal и Crypto (USDT).

export function PaymentTypeLogo({
  type,
  className,
}: {
  type: string;
  className?: string;
}) {
  if (type === "visa") {
    return (
      <svg viewBox="0 0 76 32" className={className} role="img" aria-label="Visa">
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
  if (type === "mastercard") {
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
  if (type === "unionpay") {
    return (
      <svg
        viewBox="0 0 76 32"
        className={className}
        role="img"
        aria-label="UnionPay"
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
        <rect x="10" y="5" width="18" height="14" rx="2.5" fill="#E21836" fillOpacity="0.9" />
        <rect x="24" y="5" width="18" height="14" rx="2.5" fill="#00447C" fillOpacity="0.88" />
        <rect x="38" y="5" width="18" height="14" rx="2.5" fill="#007B84" fillOpacity="0.88" />
        <text
          x="38"
          y="27.5"
          textAnchor="middle"
          fontFamily="Arial, Helvetica, sans-serif"
          fontSize="7.5"
          fontWeight="700"
          fill="#1F2E4A"
        >
          UnionPay
        </text>
      </svg>
    );
  }
  if (type === "paypal") {
    return (
      <svg
        viewBox="0 0 76 32"
        className={className}
        role="img"
        aria-label="PayPal"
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
          fontSize="16"
          fontStyle="italic"
          fontWeight="800"
        >
          <tspan fill="#003087">Pay</tspan>
          <tspan fill="#009CDE">Pal</tspan>
        </text>
      </svg>
    );
  }
  if (type === "crypto") {
    return (
      <svg
        viewBox="0 0 76 32"
        className={className}
        role="img"
        aria-label="Crypto USDT"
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
        <circle cx="22" cy="16" r="10" fill="#26A17B" />
        <path
          d="M16 12.5 H28 M22 12.5 V22 M18.5 17.5 H25.5"
          stroke="#FFFFFF"
          strokeWidth="1.7"
          strokeLinecap="round"
          fill="none"
        />
        <text
          x="49"
          y="20.5"
          textAnchor="middle"
          fontFamily="Arial, Helvetica, sans-serif"
          fontSize="12"
          fontWeight="800"
          fill="#26A17B"
        >
          USDT
        </text>
      </svg>
    );
  }
  return null;
}
