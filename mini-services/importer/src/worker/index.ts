import { Worker, type Job } from "bullmq";
import { db } from "../lib/db";
import { env } from "../lib/env";
import { logger } from "../lib/logger";
import { createRedisConnection, QUEUE_NAME, QUEUE_PREFIX } from "../lib/queue";
import { getStorage } from "../lib/storage";

/**
 * Воркер модуля импорта — отдельный процесс, не внутри Next.js.
 *
 * Этап 1: воркер подключается к Redis, проверяет собственную БД importer и
 * хранилище и готов принимать задачи. Реальная обработка (скрапинг,
 * изображения, создание Product через API сайта) появится на этапах 4–6.
 */

const connection = createRedisConnection({ name: `importer-worker-${process.pid}` });

const worker = new Worker(
  QUEUE_NAME,
  async (job: Job) => {
    logger.info(
      { jobId: job.id, jobName: job.name },
      "Получена задача импорта; обработка будет реализована на этапе 4",
    );

    return { processed: false, reason: "Обработка задач появится на этапе 4" };
  },
  {
    connection,
    prefix: QUEUE_PREFIX,
    concurrency: env.WORKER_CONCURRENCY,
  },
);

worker.on("ready", () => {
  logger.info({ queue: QUEUE_NAME, prefix: QUEUE_PREFIX }, "Воркер подключён к Redis");
});

worker.on("error", (error) => {
  logger.error({ err: error }, "Ошибка воркера");
});

worker.on("failed", (job, error) => {
  logger.error({ jobId: job?.id, err: error }, "Задача завершилась ошибкой");
});

worker.on("completed", (job) => {
  logger.info({ jobId: job.id }, "Задача обработана");
});

async function main(): Promise<void> {
  logger.info(
    {
      queue: QUEUE_NAME,
      prefix: QUEUE_PREFIX,
      concurrency: env.WORKER_CONCURRENCY,
      storageDriver: env.STORAGE_DRIVER,
      database: describeDatabase(env.IMPORTER_DATABASE_URL),
    },
    "Воркер импорта запускается",
  );

  // Проверяем БД importer и хранилище до подключения к очереди: если инфраструктура
  // недоступна, воркер должен упасть сразу и заметно, а не «висеть».
  await db.$queryRaw`SELECT 1`;
  await getStorage().ping();
  await worker.waitUntilReady();

  logger.info("Воркер импорта готов к работе");
}

let shuttingDown = false;

async function shutdown(reason: string, initialExitCode = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  logger.info({ reason }, "Останавливаем воркер импорта");

  const forceExit = setTimeout(() => {
    logger.error("Воркер не остановился за 10 секунд — принудительный выход");
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  let exitCode = initialExitCode;

  try {
    await worker.close();
    await connection.quit();
    await db.$disconnect();
  } catch (error) {
    logger.error({ err: error }, "Ошибка при остановке воркера");
    exitCode = 1;
  } finally {
    clearTimeout(forceExit);
  }

  logger.info("Воркер импорта остановлен");
  process.exit(exitCode);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

void main().catch(async (error: unknown) => {
  logger.fatal({ err: error }, "Воркер импорта не смог запуститься");
  await shutdown("startup-error", 1);
});

/** Не логируем строку подключения целиком: в ней могут быть учётные данные. */
function describeDatabase(databaseUrl: string): string {
  return databaseUrl.startsWith("file:") ? databaseUrl : "[redacted]";
}
