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
  /**
   * false — команды падают сразу, если соединение не готово, вместо ожидания
   * реконнекта в offline-очереди. Нужно продюсеру: API импорта должен
   * ответить 500, а не зависнуть при остановленном Redis.
   */
  enableOfflineQueue?: boolean;
}

export function createRedisConnection(options: RedisConnectionOptions = {}): IORedis {
  const {
    name = "importer",
    maxRetriesPerRequest = null,
    connectTimeout = 10_000,
    commandTimeout,
    retryStrategy,
    enableOfflineQueue = true,
  } = options;

  const client = new IORedis(env.REDIS_URL, {
    connectionName: name,
    // BullMQ требует null, иначе команды падают при временном обрыве связи.
    maxRetriesPerRequest,
    connectTimeout,
    commandTimeout,
    retryStrategy,
    enableOfflineQueue,
  });

  // Ошибка соединения не должна ронять процесс необработанным событием.
  client.on("error", (error) => {
    logger.warn({ err: error, connection: name }, "Redis: ошибка соединения");
  });

  return client;
}

let scrapeQueue: Queue | null = null;
let scrapeQueueClient: IORedis | null = null;

/** Таймаут ожидания готовности продюсера до постановки задачи. */
const PRODUCER_READY_TIMEOUT_MS = 1_200;

/** Ленивый singleton очереди: одно подключение на процесс. */
export function getScrapeQueue(): Queue {
  if (!scrapeQueue) {
    scrapeQueueClient = createRedisConnection({
      name: "importer-queue",
      connectTimeout: 2_000,
      // Продюсер не копит команды при недоступном Redis: add() отклоняется
      // сразу, и API импорта отвечает 500, не дожидаясь таймаута.
      enableOfflineQueue: false,
    });

    scrapeQueue = new Queue(QUEUE_NAME, {
      connection: scrapeQueueClient,
      prefix: QUEUE_PREFIX,
    });
  }

  return scrapeQueue;
}

/**
 * Ждёт готовности соединения продюсера, но не дольше таймаута.
 *
 * Без этой проверки BullMQ при недоступном Redis держит add() в инициализации
 * (`Queue.client` ждёт reconnect бесконечно). Внешний withTimeout в API отвечал
 * бы 500, но сам add() оставался бы в памяти и выполнялся после старта Redis —
 * задача без импорта появлялась бы в очереди. Поэтому add() вызывается только
 * при готовом соединении, а иначе попытка сразу завершается ошибкой.
 */
async function waitForProducerReady(client: IORedis): Promise<void> {
  if (client.status === "ready") return;

  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      client.off("ready", onReady);
      client.off("end", onEnd);
    };
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onEnd = () => {
      cleanup();
      reject(new Error("Соединение с Redis закрыто"));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Redis недоступен"));
    }, PRODUCER_READY_TIMEOUT_MS);

    client.once("ready", onReady);
    client.once("end", onEnd);
  });
}

export async function closeScrapeQueue(): Promise<void> {
  if (!scrapeQueue) return;

  const queue = scrapeQueue;
  const client = scrapeQueueClient;
  scrapeQueue = null;
  scrapeQueueClient = null;
  await queue.close();
  client?.disconnect();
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

export type ImportJobState =
  | "absent"
  | "active"
  | "waiting"
  | "delayed"
  | "prioritized"
  | "paused"
  | "waiting-children"
  | "completed"
  | "failed"
  | "unknown";

/** Состояния, в которых задача уже стоит в очереди и не должна дублироваться. */
const QUEUED_JOB_STATES = new Set<ImportJobState>([
  "active",
  "waiting",
  "delayed",
  "prioritized",
  "paused",
  "waiting-children",
]);

export function isQueuedJobState(state: ImportJobState): boolean {
  return QUEUED_JOB_STATES.has(state);
}

/** Текущее состояние задачи импорта; absent — задачи нет вообще. */
export async function getImportJobState(importId: number): Promise<ImportJobState> {
  const job = await getScrapeQueue().getJob(importJobId(importId));
  if (!job) return "absent";

  return (await job.getState()) as ImportJobState;
}

export interface EnqueueImportResult {
  /** false — задача уже была в очереди и повторно не добавлялась. */
  enqueued: boolean;
  /** Состояние до постановки; absent — задачи не было. */
  previousState: ImportJobState;
}

/**
 * Ставит импорт в очередь (или переставляет, если старая задача завершилась).
 *
 * BullMQ не добавит задачу с существующим jobId ни в каком состоянии, а
 * completed/failed хранятся по removeOnComplete/removeOnFail. Поэтому такую
 * задачу сначала удаляем, и только затем добавляем заново; активную или
 * ожидающую задачу не трогаем.
 */
export async function enqueueImport(importId: number): Promise<EnqueueImportResult> {
  const data: ScrapeJobData = { importId };

  // Сначала убеждаемся, что соединение готово: иначе add() повиснет в
  // инициализации BullMQ и выполнится уже после ответа API (см. выше).
  getScrapeQueue();
  if (!scrapeQueueClient) {
    throw new Error("Соединение с Redis не создано");
  }
  await waitForProducerReady(scrapeQueueClient);

  const queue = getScrapeQueue();
  const jobId = importJobId(importId);
  const existing = await queue.getJob(jobId);
  const previousState: ImportJobState = existing
    ? ((await existing.getState()) as ImportJobState)
    : "absent";

  if (existing && isQueuedJobState(previousState)) {
    return { enqueued: false, previousState };
  }

  if (existing) {
    try {
      // completed/failed/unknown: освобождаем jobId.
      await existing.remove();
    } catch (error) {
      const actualState = await getImportJobState(importId);
      if (isQueuedJobState(actualState)) {
        // Гонка: задача успела стать активной — второй экземпляр не нужен.
        return { enqueued: false, previousState: actualState };
      }

      throw error;
    }
  }

  await queue.add("import", data, {
    jobId,
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 100,
    removeOnFail: 500,
  });

  return { enqueued: true, previousState };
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
