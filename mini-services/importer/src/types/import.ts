import type { SourceName } from "@/lib/sources";
import type { ItemDetails } from "@/lib/item-details";

/**
 * Контракты модуля импорта.
 *
 * ScrapeJobData — полезная нагрузка задачи BullMQ; воркер (этап 4) получает
 * только идентификатор импорта и сам читает ImportItem из БД.
 *
 * CreateImportResult / ImportDetailsResult — форма ответов API (даты ISO).
 */

export interface ScrapeJobData {
  importId: number;
}

export interface ImportItemResult {
  id: number;
  url: string;
  source: SourceName;
  status: string;
  productId: number | null;
}

export interface ImportItemDetails extends ImportItemResult {
  error: string | null;
  /** Детали обогащения (источники фото/описания, провайдер перевода) */
  details: ItemDetails | null;
}

export interface CreateImportResult {
  importId: number;
  status: string;
  kind: string;
  totalItems: number;
  items: ImportItemResult[];
}

export interface ImportDetailsResult {
  id: number;
  status: string;
  kind: string;
  totalItems: number;
  createdAt: string;
  updatedAt: string;
  items: ImportItemDetails[];
}

export interface ImportListEntry {
  id: number;
  kind: string;
  status: string;
  totalItems: number;
  createdAt: string;
  updatedAt: string;
  counts: Record<string, number>;
}

export interface ImportListResult {
  imports: ImportListEntry[];
}
