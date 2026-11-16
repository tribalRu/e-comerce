import type { SourceName } from "@/lib/sources";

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
}

export interface CreateImportResult {
  importId: number;
  status: string;
  totalItems: number;
  items: ImportItemResult[];
}

export interface ImportDetailsResult {
  id: number;
  status: string;
  totalItems: number;
  createdAt: string;
  updatedAt: string;
  items: ImportItemDetails[];
}
