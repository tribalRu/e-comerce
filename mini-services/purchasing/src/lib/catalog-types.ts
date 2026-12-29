export interface CatalogProduct {
  id: number;
  name: string;
  sourceName: string;
  sourceCodes: string;
  status: string;
}

/** Английское название позиции для заказа; русское — только фолбэк. */
export function catalogProductOrderName(product: Pick<CatalogProduct, "name" | "sourceName">): string {
  return product.sourceName.trim() || product.name.trim();
}

/** Только значения кодов площадок: JSON SourceCodes превращается в «JKM52, B001». */
export function catalogProductCodeValues(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  try {
    const parsed = JSON.parse(value) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const values: string[] = [];
      const collect = (entry: unknown) => {
        if (Array.isArray(entry)) {
          entry.forEach(collect);
          return;
        }
        if (typeof entry === "string" || typeof entry === "number") {
          const text = String(entry).trim();
          if (text && !values.includes(text)) values.push(text);
        }
      };
      Object.entries(parsed as Record<string, unknown>).forEach(([key, entry]) => {
        if (key.toLowerCase() !== "upc") collect(entry);
      });
      return values.join(", ");
    }
  } catch {
    /* не JSON — оставляем как введено */
  }
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry && !/^\d{12,14}$/.test(entry))
    .join(", ");
}
