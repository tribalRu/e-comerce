import { Queue } from "bullmq";
import IORedis, { type RedisOptions } from "ioredis";
import type { ScrapeJobData } from "@/types/import";
import { env } from "./env";
import { logger } from "./logger";

/**
 * Очередь импорта (BullMQ) и подключение к Redis.
 *
 * Очередь создаёт только тот процесс, которому она нужна (воркер, будущий API
 * импорта). Healthcheck использует отдельное короткоживущее подключение, чтобы
 * не держать очередь в веб-процессе.
 */

export const QUEUE_NAME = env.WORKER_QUEUE_NAME;
export const QUEUE_PREFIX = env.REDIS_QUEUE_PREFIX;

export interface RedisConnectionOptions {
  /** Имя подключения в Redis (CLIENT SETNAME) — для диагностики. */
  name?: string;
  maxRetriesPerRequest?: number | null;
  connectTimeout?: number;
  commandTimeout?: number;
  retryStrategy?: RedisOptions["retryStrategy"];
}

export function createRedisConnection(options: RedisConnectionOptions = {}): IORedis {
  const {
    name = "importer",
    maxRetriesPerRequest = null,
    connectTimeout = 10_000,
    commandTimeout,
    retryStrategy,
  } = options;

  const client = new IORedis({
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    connectionName: name,
    // BullMQ требует null, иначе команды падают при временном обрыве связи.
    maxRetriesPerRequest,
    connectTimeout,
    commandTimeout,
    retryStrategy,
  });

  // Ошибка соединения не должна ронять процесс необработанным событием.
  client.on("error", (error) => {
    logger.warn({ err: error, connection: name }, "Redis: ошибка соединения");
  });

  return client;
}

let scrapeQueue: Queue | null = null;

/** Ленивый singleton очереди: одно подключение на процесс. */
export function getScrapeQueue(): Queue {
  if (!scrapeQueue) {
    scrapeQueue = new Queue(QUEUE_NAME, {
      connection: createRedisConnection({ name: "importer-queue" }),
      prefix: QUEUE_PREFIX,
    });
  }

  return scrapeQueue;
}

export async function closeScrapeQueue(): Promise<void> {
  if (!scrapeQueue) return;

  const queue = scrapeQueue;
  scrapeQueue = null;
  await queue.close();
}

/** Проверка Redis для healthcheck: PING с жёстким таймаутом. */
export async function pingRedis(timeoutMs = 3_000): Promise<void> {
  const client = createRedisConnection({
    name: "importer-health",
    maxRetriesPerRequest: 1,
    connectTimeout: 2_000,
    retryStrategy: () => null,
  });

  try {
    await withTimeout(client.ping(), timeoutMs, "Redis не ответил на PING");
  } finally {
    client.disconnect();
  }
}

/**
 * Детерминированный id задачи импорта: повторная постановка того же импорта
 * не создаёт дубликат задачи в очереди.
 *
 * Важно: BullMQ 5 запрещает ':' в кастомных jobId («Custom Id cannot contain :»,
 * см. Job.validateOptions), поэтому формат — `import-{id}` вместо `import:{id}`.
 */
export function importJobId(importId: number): string {
  return `import-${importId}`;
}

/**
 * Ставит импорт в очередь. Имя задачи — "import", jobId детерминированный:
 * повторная постановка того же импорта не создаст дубликат задачи.
 *
 * Ошибки Redis/BullMQ не глотаем: маршрут помечает импорт failed и возвращает 500.
 */
export async function enqueueImport(importId: number): Promise<void> {
  const data: ScrapeJobData = { importId };

  await getScrapeQueue().add("import", data, {
    jobId: importJobId(importId),
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 100,
    removeOnFail: 500,
  });
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
