// Серверная часть справочников характеристик: досев значений по умолчанию.
//
// Вынесено из роута, чтобы пользоваться и админским GET /api/spec-options,
// и внутренним GET /api/internal/catalog/spec-options (importer).
// Отдельный модуль нужен потому, что src/lib/spec-options.ts импортируется
// клиентскими компонентами и не должен тянуть за собой Prisma.

import { db } from "@/lib/db";
import { defaultSpecOptionRows } from "@/lib/spec-options";

const optionKey = (field: string, value: string): string => field + "|" + value;

/**
 * Досев значений по умолчанию: добавляет только отсутствующие пары
 * (field, value). При первом обращении заполняет пустую таблицу, при выходе
 * новых полей (например, countryOfOrigin) дополняет справочник без миграций.
 */
export async function ensureSpecOptionDefaults(): Promise<void> {
  const rows = defaultSpecOptionRows();
  const existing = await db.specOption.findMany({
    select: { field: true, value: true },
  });
  // Дефолты засеиваются только в ПОЛНОСТЬЮ пустое поле: иначе удалённое
  // админом значение («Saran») возвращалось при каждом чтении справочника.
  const fieldsWithRows = new Set(existing.map((option) => option.field));
  const missing = rows.filter((row) => !fieldsWithRows.has(row.field));
  if (missing.length === 0) return;

  try {
    // skipDuplicates на SQLite не поддерживается — уникальность (field,
    // parentField, parentValue, value) уже обеспечена фильтром выше,
    // а гонку параллельных запросов гасим перехватом ошибки
    await db.specOption.createMany({ data: missing });
  } catch {
    // Параллельный запрос уже заполнил таблицу — это не ошибка
  }
}
