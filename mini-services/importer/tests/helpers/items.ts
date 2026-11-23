import type { NormalizedImage, NormalizedItem } from "../../src/lib/scrapers/base";

/** Короткий конструктор нормализованных картинок и товаров для тестов. */
export function makeNormalizedImage(url: string, alt?: string): NormalizedImage {
  return alt === undefined ? { url } : { url, alt };
}

export function makeNormalizedItem(input: {
  name: string;
  sourceUrl: string;
  source?: string;
  images?: NormalizedImage[];
  originalPrice?: number;
  originalCurrency?: string;
  brand?: string;
  description?: string;
}): NormalizedItem {
  return {
    name: input.name,
    sourceUrl: input.sourceUrl,
    source: input.source ?? "youloveit",
    images: input.images ?? [makeNormalizedImage("https://example.com/img.png")],
    ...(input.originalPrice !== undefined ? { originalPrice: input.originalPrice } : {}),
    ...(input.originalCurrency !== undefined ? { originalCurrency: input.originalCurrency } : {}),
    ...(input.brand !== undefined ? { brand: input.brand } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
  };
}
