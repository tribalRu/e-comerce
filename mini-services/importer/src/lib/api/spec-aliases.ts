import { z } from "zod";
import { Prisma } from "../../generated/prisma";
import {
  ConflictError,
  DatabaseError,
  ServiceUnavailableError,
  ValidationError,
} from "./errors";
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

/** Строка справочника характеристик в ответе сайта (внешние данные — zod). */
const specOptionSchema = z.object({
  id: z.number(),
  field: z.string(),
  value: z.string(),
  parentField: z.string(),
  parentValue: z.string(),
  sort: z.number(),
});

const specDictionarySchema = z.array(specOptionSchema);

/**
 * Справочник характеристик с сайта; сайт недоступен или ответ битый — 503.
 */
export async function fetchSiteSpecDictionary(): Promise<SpecOptionRow[]> {
  let rows: unknown;
  try {
    rows = await getSpecOptions({ timeoutMs: 4000, maxAttempts: 1 });
  } catch (error) {
    if (error instanceof SiteApiError) {
      throw new ServiceUnavailableError(
        "Справочник характеристик недоступен — попробуйте позже",
        { cause: error },
      );
    }
    throw error;
  }

  const parsed = specDictionarySchema.safeParse(rows);
  if (!parsed.success) {
    throw new ServiceUnavailableError(
      "Сайт вернул некорректный справочник характеристик",
      { cause: parsed.error },
    );
  }
  return parsed.data;
}

/**
 * Каноническое RU-значение справочника для поля — то самое, что вернул
 * сайт (побайтно). Значения вне справочника поля — ValidationError (400).
 */
export function resolveAliasValue(
  field: string,
  ruValue: string,
  dictionary: SpecOptionRow[],
): string {
  let hasField = false;
  for (const row of dictionary) {
    if (row.field !== field) continue;
    hasField = true;
    if (normalizeSpecValue(row.value) === normalizeSpecValue(ruValue)) {
      return row.value;
    }
  }

  if (!hasField) {
    throw new ValidationError(
      `Поле «${field}» отсутствует в справочнике характеристик`,
    );
  }
  throw new ValidationError(
    `Значение «${ruValue}» отсутствует в справочнике поля «${field}»`,
  );
}

/** JSON из уже проверенного по подписи тела; пустое/битое тело — 400. */
export function parseJsonBody(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new ValidationError("Тело запроса должно быть корректным JSON");
  }
}

/**
 * Операция с БД алиасов: нарушение уникального индекса — 409, прочие
 * ошибки Prisma — DatabaseError (500), как в остальном API importer'а.
 */
export async function runDb<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("Такой алиас уже существует");
    }
    throw new DatabaseError("Не удалось выполнить операцию с алиасами", {
      cause: error,
    });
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
