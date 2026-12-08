// Слияние характеристик при refresh: источник иногда отдаёт урезанную
// страницу (пустые атрибуты), и полная перезапись стирала ранее собранные
// значения. Новые непустые значения побеждают, отсутствующие/пустые
// сохраняют прежние; dimensions сливаются по полям.

function parseRecord(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** Непустое значение характеристики: "" / [] / null / undefined не считаются. */
function isPresent(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true; // числа (включая 0), объекты, булевы
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Слияние плоских JSON-объектов (коды площадок): incoming поверх existing. */
export function mergeJsonKeepingOld(existingRaw: string, incomingRaw: string): string {
  return JSON.stringify({ ...parseRecord(existingRaw), ...parseRecord(incomingRaw) });
}

/** Слияние JSON-характеристик: incoming поверх existing без потери данных. */
export function mergeSpecsJson(existingRaw: string, incomingRaw: string): string {
  const existing = parseRecord(existingRaw);
  const incoming = parseRecord(incomingRaw);
  const merged: Record<string, unknown> = { ...existing };

  for (const [key, value] of Object.entries(incoming)) {
    if (key === "dimensions" && isRecord(value)) {
      const previous = isRecord(existing[key]) ? existing[key] : {};
      const dimensions: Record<string, unknown> = { ...previous };
      for (const [dimensionKey, dimensionValue] of Object.entries(value)) {
        if (isPresent(dimensionValue)) dimensions[dimensionKey] = dimensionValue;
      }
      if (Object.keys(dimensions).length > 0) merged[key] = dimensions;
      continue;
    }

    if (isPresent(value)) merged[key] = value;
  }

  return JSON.stringify(merged);
}
