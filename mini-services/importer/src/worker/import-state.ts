import { db } from "../lib/db";
import { logger } from "../lib/logger";

/**
 * Итоговый статус импорта.
 *
 * Правило: completed — если есть хотя бы один created, updated или skipped;
 * failed — если все элементы failed. Функция вызывается только когда
 * незавершённых (pending/processing) элементов не осталось.
 */

export type ImportFinalStatus = "completed" | "failed";

export async function finalizeImport(importId: number): Promise<ImportFinalStatus> {
  const items = await db.importItem.findMany({
    where: { importId },
    select: { status: true },
  });

  const status: ImportFinalStatus = items.some(
    (item) =>
      item.status === "created" ||
      item.status === "updated" ||
      item.status === "skipped",
  )
    ? "completed"
    : "failed";

  await db.import.update({
    where: { id: importId },
    data: { status },
  });

  logger.info(
    {
      importId,
      status,
      items: items.length,
      created: items.filter((item) => item.status === "created").length,
      skipped: items.filter((item) => item.status === "skipped").length,
      updated: items.filter((item) => item.status === "updated").length,
      failed: items.filter((item) => item.status === "failed").length,
    },
    "Импорт завершён",
  );

  return status;
}
