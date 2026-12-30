// Определение транспортной компании по формату трек-номера.
// Эвристика по префиксу/длине номера: распознаёт основные US/EU перевозчики,
// чей формат однозначен, чтобы автоматически заполнять поле «Транспортная
// компания» (ТК). Если формат неоднозначный — возвращает null.

export interface CarrierRule {
  carrier: string;
  pattern: RegExp;
}

// Порядок важен: более специфичные правила стоят раньше общих.
const CARRIER_RULES: CarrierRule[] = [
  { carrier: "UPS", pattern: /^1Z[0-9A-Z]{16}$/ },
  { carrier: "Amazon Logistics", pattern: /^TBA\d{10,}$/ },
  { carrier: "USPS", pattern: /^[A-Z]{2}\d{9}US$/ },
  { carrier: "USPS", pattern: /^9\d{19,21}$/ },
  { carrier: "DHL", pattern: /^[A-Z]{2}\d{9}DE$/ },
  { carrier: "DHL", pattern: /^GM\d{16}$/ },
  { carrier: "DHL", pattern: /^JD[0-9A-Z]{10,}$/ },
  { carrier: "DHL", pattern: /^\d{10}$/ },
  { carrier: "OnTrac", pattern: /^C\d{14}$/ },
  { carrier: "FedEx", pattern: /^\d{12}$/ },
  { carrier: "FedEx", pattern: /^\d{15}$/ },
  { carrier: "FedEx", pattern: /^\d{20}$/ },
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
  return null;
}
