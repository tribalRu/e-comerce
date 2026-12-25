// SQLite FTS5-поиск по каталогу. При ошибке/отсутствии индекса возвращает null,
// чтобы вызывающий код мог откатиться на JS-матчер.

import { db } from "@/lib/db";
import { buildFtsQuery } from "@/lib/search";

export async function findProductIdsByFts(rawQuery: string): Promise<number[] | null> {
  const match = buildFtsQuery(rawQuery);
  if (match === null) return null;
  try {
    const rows = await db.$queryRaw<{ id: number }[]>`
      SELECT "rowid" AS "id" FROM "ProductFts" WHERE "ProductFts" MATCH ${match}
    `;
    return rows.map((row) => Number(row.id));
  } catch (error) {
    console.error("FTS-поиск недоступен, используется JS-фолбэк:", error);
    return null;
  }
}
