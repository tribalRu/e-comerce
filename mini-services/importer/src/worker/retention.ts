import { readdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { db } from "../lib/db";
import { env } from "../lib/env";
import { logger } from "../lib/logger";
import { resolveFromRepoRoot } from "../lib/paths";

/**
 * Ретеншн (уборка накоплений):
 *   • pruneImports — завершённые/проваленные импорты сверх IMPORT_RETENTION_COUNT.
 *     Каскадом уходят ImportItem и ImageCandidate; SeenImage (дедуп refresh)
 *     и кэш Translation (экономия LLM) намеренно не затрагиваются.
 *   • pruneScraperLogs — сырые ответы скраперов (logs/<source>/*.json)
 *     старше IMPORT_LOG_RETENTION_DAYS: по ~МБ на скрейп, диск конечен.
 *
 * Обе функции не влияют на результат импорта: вызывающий глотает ошибки.
 */

const DELETABLE_STATUSES = ["completed", "failed"];

export async function pruneImports(
  keep: number = env.IMPORT_RETENTION_COUNT,
): Promise<number> {
  const prunable = await db.import.findMany({
    where: { status: { in: DELETABLE_STATUSES } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });

  const stale = prunable.slice(keep).map((row) => row.id);
  if (stale.length === 0) return 0;

  // Статус перепроверяется в where: импорт могли переоткрыть в processing,
  // пока читали список — такие не удаляются.
  const result = await db.import.deleteMany({
    where: { id: { in: stale }, status: { in: DELETABLE_STATUSES } },
  });

  if (result.count > 0) {
    logger.info({ deleted: result.count, keep }, "Ретеншн: лишние импорты удалены");
  }
  return result.count;
}

/** Корень каталога сырых ответов: logs/<source>/*.json. */
export function scraperLogsDir(): string {
  return resolveFromRepoRoot("mini-services/importer/logs");
}

export async function pruneScraperLogs(
  logsRoot: string = scraperLogsDir(),
  now: number = Date.now(),
): Promise<number> {
  const days = env.IMPORT_LOG_RETENTION_DAYS;
  if (days <= 0) return 0;

  const cutoff = now - days * 86_400_000;
  let deleted = 0;

  let sources: string[];
  try {
    sources = await readdir(logsRoot);
  } catch {
    return 0; // Каталога логов ещё нет — чистить нечего
  }

  for (const source of sources) {
    const sourceDir = path.join(logsRoot, source);
    let files: string[];
    try {
      files = await readdir(sourceDir);
    } catch {
      continue; // Это не каталог источников (мусорный файл) — пропускаем
    }

    for (const file of files) {
      const filePath = path.join(sourceDir, file);
      try {
        const stats = await stat(filePath);
        if (!stats.isFile() || stats.mtimeMs >= cutoff) continue;
        await unlink(filePath);
        deleted += 1;
      } catch (error) {
        logger.warn(
          { err: error, filePath },
          "Ретеншн: файл сырого ответа не удалён",
        );
      }
    }
  }

  if (deleted > 0) {
    logger.info({ deleted, days }, "Ретеншн: старые сырые ответы скраперов удалены");
  }
  return deleted;
}
