// Коды площадок из снапшота OrderItem.sourceCodes (JSON).
// Используются в карточке заказа и в сводке «Заказы покупателей».

export const SOURCE_CODE_LABELS: Record<string, string> = {
  amazon: "Amazon",
  target: "Target",
  walmart: "Walmart",
  mattel: "Mattel",
  sku: "SKU",
  upc: "UPC/EAN",
};

export interface ParsedOrderCode {
  key: string;
  label: string;
  value: string;
}

export function parseOrderSourceCodes(value: string): ParsedOrderCode[] {
  if (!value) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];

  const record = parsed as Record<string, unknown>;
  const knownKeys = Object.keys(SOURCE_CODE_LABELS);
  const extraKeys = Object.keys(record).filter((key) => !knownKeys.includes(key));
  const result: ParsedOrderCode[] = [];
  for (const key of [...knownKeys, ...extraKeys]) {
    const raw = record[key];
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    result.push({
      key,
      label: SOURCE_CODE_LABELS[key] ?? key,
      value: trimmed,
    });
  }
  return result;
}

export function sourceCodeOrder(key: string): number {
  const index = Object.keys(SOURCE_CODE_LABELS).indexOf(key);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}
