import { ValidationError, ServiceUnavailableError } from "./errors";
import { normalizeSpecValue } from "../spec-map";
import { getSpecOptions, SiteApiError, type SpecOptionRow } from "../siteApi";

/**
 * Общие части API ручного словаря EN→RU (Task 3).
 *
 * Справочник характеристик живёт на сайте: алиас проверяется по нему, и
 * сайт недоступен — это 503, а не ошибка алиаса.
 */

/** Запись таблицы SpecAlias в БД importer'а. */
export interface SpecAliasRecord {
  id: number;
  field: string;
  enValue: string;
  ruValue: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Алиас в ответе API (даты — ISO-строки). */
export interface SpecAliasItem {
  id: number;
  field: string;
  enValue: string;
  ruValue: string;
  createdAt: string;
  updatedAt: string;
}

/** Справочник характеристик с сайта; сайт недоступен — 503. */
export async function fetchSpecDictionary(): Promise<SpecOptionRow[]> {
  try {
    return await getSpecOptions({ timeoutMs: 4000, maxAttempts: 1 });
  } catch (error) {
    if (error instanceof SiteApiError) {
      throw new ServiceUnavailableError(
        "Справочник характеристик недоступен — попробуйте позже",
        { cause: error },
      );
    }
    throw error;
  }
}

/**
 * Поле алиаса должно быть в справочнике, а ruValue — среди значений этого
 * поля. Иначе — ValidationError (400).
 */
export function assertAliasValues(
  field: string,
  ruValue: string,
  dictionary: SpecOptionRow[],
): void {
  const values = new Set<string>();
  for (const row of dictionary) {
    if (row.field === field) values.add(normalizeSpecValue(row.value));
  }

  if (values.size === 0) {
    throw new ValidationError(
      `Поле «${field}» отсутствует в справочнике характеристик`,
    );
  }
  if (!values.has(normalizeSpecValue(ruValue))) {
    throw new ValidationError(
      `Значение «${ruValue}» отсутствует в справочнике поля «${field}»`,
    );
  }
}

/** JSON из уже проверенного по подписи тела; пустое/битое тело — 400. */
export function parseJsonBody(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new ValidationError("Тело запроса должно быть корректным JSON");
  }
}

/** Запись БД → контракт ответа. */
export function serializeSpecAlias(record: SpecAliasRecord): SpecAliasItem {
  return {
    id: record.id,
    field: record.field,
    enValue: record.enValue,
    ruValue: record.ruValue,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
