import type { SourceName } from "@/lib/sources";
import type {
  CreateImportResult,
  ImportDetailsResult,
  ImportItemDetails,
  ImportItemResult,
} from "@/types/import";

/**
 * Приведение записей Prisma к контракту API.
 *
 * Наружу отдаём только поля контракта: даты — ISO-строками, служебные
 * поля БД не попадают в ответ.
 */

interface ImportItemRecord {
  id: number;
  url: string;
  source: string;
  status: string;
  productId: number | null;
  error: string | null;
}

interface ImportItemsRecord {
  id: number;
  status: string;
  totalItems: number;
  createdAt: Date;
  updatedAt: Date;
  items: ImportItemRecord[];
}

/** Элемент в ответе POST: без error/дат — импорт только что создан. */
export function serializeImportItem(item: ImportItemRecord): ImportItemResult {
  return {
    id: item.id,
    url: item.url,
    source: item.source as SourceName,
    status: item.status,
    productId: item.productId,
  };
}

/** Ответ POST /api/imports. */
export function serializeCreateImport(
  record: ImportItemsRecord,
): CreateImportResult {
  return {
    importId: record.id,
    status: record.status,
    totalItems: record.totalItems,
    items: record.items.map(serializeImportItem),
  };
}

/** Ответ GET /api/imports/[id]. */
export function serializeImportDetails(
  record: ImportItemsRecord,
): ImportDetailsResult {
  const items: ImportItemDetails[] = record.items.map((item) => ({
    ...serializeImportItem(item),
    error: item.error,
  }));

  return {
    id: record.id,
    status: record.status,
    totalItems: record.totalItems,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    items,
  };
}
