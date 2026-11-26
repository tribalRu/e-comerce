import { Worker, type Job } from "bullmq";
import { db } from "../lib/db";
import { env } from "../lib/env";
import { logger } from "../lib/logger";
import {
  QUEUE_NAME,
  QUEUE_PREFIX,
  closeScrapeQueue,
  createRedisConnection,
  enqueueImport,
  getImportJobState,
  isQueuedJobState,
} from "../lib/queue";
import { getStorage } from "../lib/storage";
import { checkYouLoveItRuntime } from "../lib/scrapers";
import type { ScrapeJobData } from "../types/import";
import { processImport, type ProcessImportResult } from "./processor";
import { registerShutdown } from "./shutdown";

/**
 * Воркер модуля импорта — отдельный процесс, не внутри Next.js.
 *
 * Обрабатывает задачи из очереди, пишет только в свою БД (Import/ImportItem),
 * а каталог меняет исключительно через подписанный API сайта.
 */

/** Импорт без активной задачи и без обновлений дольше этого времени считается зависшим. */
const STALE_IMPORT_MS = 2 * 60 * 1000;

/**
 * Задача может обрабатывать 5 URL × 8 картинок: скачивание и sharp идут
 * дольше стандартных 30 с. BullMQ продлевает блокировку сам, но запас
 * в 120 с защищает от ложного stalled на медленном mock/канале.
 */
const WORKER_LOCK_DURATION_MS = 120_000;
const WORKER_STALLED_INTERVAL_MS = 30_000;

const connection = createRedisConnection({ name: `importer-worker-${process.pid}` });

const worker = new Worker<ScrapeJobData, ProcessImportResult>(
  QUEUE_NAME,
  processImport,
  {
    connection,
    prefix: QUEUE_PREFIX,
    concurrency: env.WORKER_CONCURRENCY,
    lockDuration: WORKER_LOCK_DURATION_MS,
    stalledInterval: WORKER_STALLED_INTERVAL_MS,
  },
);

worker.on("ready", () => {
  logger.info({ queue: QUEUE_NAME, prefix: QUEUE_PREFIX }, "Воркер подключён к Redis");
});

worker.on("error", (error) => {
  logger.error({ err: error }, "Ошибка воркера");
});

worker.on("failed", (job, error) => {
  logger.error(
    {
      jobId: job?.id,
      importId: job?.data.importId,
      attemptsMade: job?.attemptsMade,
      attempts: job?.opts.attempts,
      err: error,
    },
    "Задача завершилась ошибкой",
  );
});

worker.on("completed", (job, result) => {
  logger.info(
    { jobId: job.id, importId: job.data.importId, result },
    "Задача обработана",
  );
});

worker.on("stalled", (jobId) => {
  logger.warn({ jobId }, "Задача зависла и будет перезапущена");
});

const shutdown = registerShutdown({
  worker,
  connection,
  db,
  closeQueue: closeScrapeQueue,
});

async function main(): Promise<void> {
  logger.info(
    {
      queue: QUEUE_NAME,
      prefix: QUEUE_PREFIX,
      concurrency: env.WORKER_CONCURRENCY,
      scraperMode: env.SCRAPER_MODE,
      storageDriver: env.STORAGE_DRIVER,
      database: describeDatabase(env.IMPORTER_DATABASE_URL),
    },
    "Воркер импорта запускается",
  );

  // Сайдкар YouLoveIt не должен мешать старту воркера: если venv не создан
  // или скрипт не найден, остальные источники продолжают работать, а
  // youloveit будет падать с ProviderNotConfiguredError без повторов.
  if (env.SCRAPER_MODE === "real") {
    const runtime = checkYouLoveItRuntime();

    if (!runtime.available) {
      logger.warn(
        {
          pythonPath: runtime.pythonPath,
          scriptPath: runtime.scriptPath,
          reason: runtime.reason,
        },
        "YouLoveIt: окружение Python не настроено — импорт youloveit будет завершаться ошибкой",
      );
    }

    // Так же и Crawlbase: без токена amazon/walmart/target завершаются
    // ProviderNotConfiguredError без повторов, остальные источники работают.
    if (!env.CRAWLBASE_TOKEN) {
      logger.warn(
        {},
        "Crawlbase: не задан CRAWLBASE_TOKEN — импорт amazon/walmart/target будет завершаться ошибкой",
      );
    }
  }

  // Проверяем БД importer и хранилище до подключения к очереди: если инфраструктура
  // недоступна, воркер должен упасть сразу и заметно, а не «висеть».
  await db.$queryRaw`SELECT 1`;
  await getStorage().ping();
  await worker.waitUntilReady();

  const recovered = await recoverStaleImports();

  logger.info({ recovered }, "Воркер импорта готов к работе");
}

/**
 * Восстановление импортов, которые остались pending/processing после падения
 * воркера: если задача уже в очереди — не дублируем, иначе ставим заново.
 */
async function recoverStaleImports(): Promise<number> {
  const cutoff = new Date(Date.now() - STALE_IMPORT_MS);

  const stale = await db.import.findMany({
    where: {
      status: { in: ["pending", "processing"] },
      updatedAt: { lt: cutoff },
    },
    select: { id: true, status: true, updatedAt: true },
    orderBy: { id: "asc" },
    take: 100,
  });

  let recovered = 0;

  for (const record of stale) {
    const state = await getImportJobState(record.id);

    if (isQueuedJobState(state)) {
      logger.info(
        { importId: record.id, jobState: state },
        "Импорт уже есть в очереди — восстановление не требуется",
      );
      continue;
    }

    try {
      const result = await enqueueImport(record.id);
      if (result.enqueued) recovered += 1;

      logger.info(
        {
          importId: record.id,
          importStatus: record.status,
          jobState: state,
          previousState: result.previousState,
          enqueued: result.enqueued,
        },
        "Зависший импорт поставлен в очередь заново",
      );
    } catch (error) {
      logger.error(
        { err: error, importId: record.id },
        "Не удалось восстановить импорт",
      );
    }
  }

  return recovered;
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

// IPC для на Windows: SIGTERM недоставим — воркер получает сообщение и вызывает
// тот же shutdown (см. tests/integration — worker-child). Регистрируется
// только при запуске с IPC-каналом и переменной WORKER_ENABLE_IPC_SHUTDOWN=1;
// в production — не выставляется (см. tests/unit/worker/index.test.ts).
if (
  typeof process.send === "function" &&
  process.env.WORKER_ENABLE_IPC_SHUTDOWN === "1" &&
  process.env.NODE_ENV !== "production"
) {
  process.on("message", (message: unknown) => {
    if (message && typeof message === "object" && (message as { type?: string }).type === "shutdown") {
      void shutdown("ipc");
    }
  });
}

void main().catch(async (error: unknown) => {
  logger.fatal({ err: error }, "Воркер импорта не смог запуститься");
  await shutdown("startup-error", 1);
});

/** Не логируем строку подключения целиком: в ней могут быть учётные данные. */
function describeDatabase(databaseUrl: string): string {
  return databaseUrl.startsWith("file:") ? databaseUrl : "[redacted]";
}
