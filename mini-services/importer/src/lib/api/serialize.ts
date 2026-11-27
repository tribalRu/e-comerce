import type { SourceName } from "@/lib/sources";
import { parseItemDetails } from "@/lib/item-details";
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
  details?: string | null;
}

interface ImportItemsRecord {
  id: number;
  status: string;
  kind: string;
  totalItems: number;
  createdAt: Date;
  updatedAt: Date;
  items: ImportItemRecord[];
}

interface ImportListRecord {
  id: number;
  kind: string;
  status: string;
  totalItems: number;
  createdAt: Date;
  updatedAt: Date;
  items: { status: string }[];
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
    kind: record.kind,
    totalItems: record.totalItems,
    items: record.items.map(serializeImportItem),
  };
}

/** Ответ GET /api/imports. */
export function serializeImportList(records: ImportListRecord[]) {
  return {
    imports: records.map((record) => ({
      id: record.id,
      kind: record.kind,
      status: record.status,
      totalItems: record.totalItems,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
      counts: countStatuses(record.items),
    })),
  };
}

/** Ответ GET /api/imports/[id]. */
export function serializeImportDetails(
  record: ImportItemsRecord,
): ImportDetailsResult {
  const items: ImportItemDetails[] = record.items.map((item) => ({
    ...serializeImportItem(item),
    error: item.error,
    details: parseItemDetails(item.details),
  }));

  return {
    id: record.id,
    status: record.status,
    kind: record.kind,
    totalItems: record.totalItems,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    items,
  };
}

const ITEM_STATUSES = [
  "pending",
  "processing",
  "created",
  "skipped",
  "updated",
  "failed",
] as const;

function countStatuses(
  items: { status: string }[],
): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const status of ITEM_STATUSES) counts[status] = 0;
  for (const item of items) {
    counts[item.status] = (counts[item.status] ?? 0) + 1;
  }

  return counts;
}
