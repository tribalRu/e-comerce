// Строки вариантов источников товара: ленивая строка ссылки импорта, общий
// конвертер строки БД в API-вид и признак «это ссылка импорта».
//
// Ссылка импорта (Product.sourceUrl) — read-only: админ не удаляет её, но
// видит в списке источников и собирает по ней карточку, поэтому строка
// создаётся лениво — когда админ работает со ссылками.

import type { ProductSource } from "@prisma/client";
import { db } from "@/lib/db";
import { isUniqueViolation } from "@/app/api/internal/catalog/_shared";
import {
  detectProductSource,
  type ProductSourceInfo,
  type ProductSourceName,
  type ProductSourcePhoto,
} from "@/lib/product-sources";

/**
 * Создаёт строку источника для ссылки импорта товара, если её ещё нет.
 * Товар без sourceUrl и ссылка с неизвестным доменом остаются без строки:
 * собрать такой источник всё равно нельзя.
 */
export async function ensureImportSourceRow(productId: number): Promise<void> {
  const product = await db.product.findUnique({
    where: { id: productId },
    select: { sourceUrl: true },
  });
  const sourceUrl = product?.sourceUrl;
  if (!sourceUrl) return;

  const source = detectProductSource(sourceUrl);
  if (!source) return;

  try {
    await db.productSource.upsert({
      where: { productId_source_url: { productId, source, url: sourceUrl } },
      create: { productId, source, url: sourceUrl, status: "pending" },
      update: {},
    });
  } catch (error) {
    // Гонка: параллельный вызов создал строку раньше — нужное состояние уже есть.
    if (isUniqueViolation(error)) return;
    throw error;
  }
}

/** Строка с ссылкой импорта — её админ удалить не может. */
export function isImportSourceRow(
  row: { source: string; url: string },
  product: { sourceUrl: string | null },
): boolean {
  return product.sourceUrl !== null && row.url === product.sourceUrl;
}

/** Строка БД → вид API (photos — JSON-строка, fetchedAt — ISO). */
export function toProductSourceInfo(row: ProductSource): ProductSourceInfo {
  return {
    id: row.id,
    source: row.source as ProductSourceName,
    url: row.url,
    status: row.status,
    error: row.error,
    name: row.name,
    description: row.description,
    photos: parsePhotos(row.photos),
    fetchedAt: row.fetchedAt ? row.fetchedAt.toISOString() : null,
  };
}

function parsePhotos(raw: string): ProductSourcePhoto[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isProductSourcePhoto);
  } catch {
    return [];
  }
}

function isProductSourcePhoto(value: unknown): value is ProductSourcePhoto {
  if (typeof value !== "object" || value === null) return false;
  const photo = value as { url?: unknown; sha256?: unknown; sourceUrl?: unknown };
  return (
    typeof photo.url === "string" &&
    typeof photo.sha256 === "string" &&
    typeof photo.sourceUrl === "string"
  );
}
