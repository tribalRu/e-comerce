// Определение транспортной компании по формату трек-номера.
// Эвристика по префиксу/длине номера: распознаёт основные перевозчики,
// чей формат однозначен, чтобы автоматически заполнять поле «Транспортная
// компания» (ТК). Если формат неоднозначный — возвращает null.

export interface CarrierRule {
  carrier: string;
  pattern: RegExp;
}

// UPU S10 (13 символов: 2 буквы + 9 цифр + код страны): оператор почты
// по стране происхождения — например, ...GB у Royal Mail, ...US у USPS.
export const S10_POSTAL_CARRIERS: Record<string, string> = {
  US: "USPS",
  GB: "Royal Mail",
  DE: "DHL",
  CA: "Canada Post",
  AU: "Australia Post",
  JP: "Japan Post",
  FR: "La Poste",
  CN: "China Post",
};

// Порядок важен: более специфичные правила стоят раньше общих.
const CARRIER_RULES: CarrierRule[] = [
  // UPS: 1Z + 16 символов
  { carrier: "UPS", pattern: /^1Z[0-9A-Z]{16}$/ },
  // Собственная доставка Amazon (TBA — США, TBC — Канада, TBM — Великобритания)
  { carrier: "Amazon Logistics", pattern: /^TB[ACM]\d{10,}$/ },
  // Собственная доставка Walmart (WFS Multichannel, WTRN — номер до передачи курьеру)
  { carrier: "Walmart WFS", pattern: /^WTRN\d{10,}$/ },
  // Собственная доставка Target (Target Last Mile Delivery / Shipt): TLMD + цифры
  { carrier: "Target Local Delivery", pattern: /^TLMD\d{10,}$/ },
  // OnTrac (включая бывший LaserShip): C/D + 14 цифр, 1LS + цифры
  { carrier: "OnTrac", pattern: /^[CD]\d{14}$/ },
  { carrier: "OnTrac", pattern: /^1LS[0-9A-Z]{10,}$/ },
  // Veho (last-mile доставка Target и др.): VH + 12 символов, либо
  // штрихкод VEHO + 3 буквы + 9 цифр
  { carrier: "Veho", pattern: /^VH[0-9A-Z]{12}$/ },
  { carrier: "Veho", pattern: /^VEHO[A-Z]{3}\d{9}$/ },
  // USPS: полный штрихкод с ZIP (420 + 5 цифр ZIP + IMpb 92–95…)
  { carrier: "USPS", pattern: /^420\d{5}(?:92|93|94|95)\d{16,}$/ },
  // USPS IMpb: 20–22 цифры, префиксы 92/93/94/95
  { carrier: "USPS", pattern: /^(?:92|93|94|95)\d{16,20}$/ },
  // DHL Paket (GS1 SSCC-18 с префиксом 0034)
  { carrier: "DHL", pattern: /^0034\d{16}$/ },
  // DHL eCommerce
  { carrier: "DHL", pattern: /^GM\d{16}$/ },
  { carrier: "DHL", pattern: /^JD[0-9A-Z]{10,}$/ },
  // DHL Express: 10 цифр
  { carrier: "DHL", pattern: /^\d{10}$/ },
  // Evri (бывший Hermes, Великобритания): 16 символов, обычно начинается с H,
  // либо 16 цифр, либо возвраты EVRI…
  { carrier: "Evri", pattern: /^H[0-9A-Z]{15}$/ },
  { carrier: "Evri", pattern: /^EVRI[0-9A-Z]{6,}$/ },
  { carrier: "Evri", pattern: /^\d{16}$/ },
  // FedEx: 12 или 15 цифр (не с 9), а также 20 цифр без 0/9 в начале
  { carrier: "FedEx", pattern: /^(?!9)\d{12}$/ },
  { carrier: "FedEx", pattern: /^(?!9)\d{15}$/ },
  { carrier: "FedEx", pattern: /^[1-8]\d{19}$/ },
];

export function normalizeTrackNumber(value: string): string {
  return value.replace(/[\s-]+/g, "").trim().toUpperCase();
}

export function detectCarrier(trackNumber: string): string | null {
  const normalized = normalizeTrackNumber(trackNumber);
  if (!normalized) return null;
  for (const rule of CARRIER_RULES) {
    if (rule.pattern.test(normalized)) return rule.carrier;
  }
  const s10 = /^[A-Z]{2}\d{9}([A-Z]{2})$/.exec(normalized);
  if (s10) {
    const carrier = S10_POSTAL_CARRIERS[s10[1]];
    if (carrier) return carrier;
  }
  return null;
}

// Ссылки на официальные страницы отслеживания перевозчиков (без API и квот).
const TRACKING_URL_BUILDERS: Record<string, (number: string) => string> = {
  UPS: (n) => `https://www.ups.com/track?tracknum=${encodeURIComponent(n)}`,
  FedEx: (n) => `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(n)}`,
  USPS: (n) =>
    `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(n)}`,
  DHL: (n) =>
    `https://www.dhl.com/global-en/home/tracking.html?tracking-id=${encodeURIComponent(n)}&submit=1`,
  "Amazon Logistics": (n) =>
    `https://track.amazon.com/tracking/${encodeURIComponent(n)}`,
  OnTrac: (n) =>
    `https://www.ontrac.com/tracking/?tracking_number=${encodeURIComponent(n)}`,
  Evri: (n) =>
    `https://www.evri.com/track/parcel/${encodeURIComponent(n)}/details`,
  "Royal Mail": (n) =>
    `https://www.royalmail.com/track-your-item#/tracking-results/${encodeURIComponent(n)}`,
  Veho: (n) => `https://track.shipveho.com/#/trackingid/${encodeURIComponent(n)}`,
};

export function carrierTrackingUrl(carrier: string, trackNumber: string): string | null {
  const builder = TRACKING_URL_BUILDERS[carrier];
  const trimmed = trackNumber.trim();
  if (!builder || trimmed === "") return null;
  return builder(trimmed);
}
