import type { Worker } from "bullmq";
import type IORedis from "ioredis";
import { logger } from "../lib/logger";

/**
 * Graceful shutdown воркера.
 *
 * Порядок: перестать брать новые задачи и дождаться текущих (Worker.close),
 * закрыть продюсерское подключение очереди, затем соединение Redis и Prisma.
 * Принудительный выход — только если остановка не уложилась в таймаут.
 */

export interface ShutdownDependencies {
  worker: Worker;
  connection: IORedis;
  db: { $disconnect(): Promise<void> };
  /** Продюсерское подключение воркера (постановка задач восстановления). */
  closeQueue?: () => Promise<void>;
  timeoutMs?: number;
}

export type Shutdown = (reason: string, exitCode?: number) => Promise<void>;

const DEFAULT_TIMEOUT_MS = 30_000;

export function registerShutdown(deps: ShutdownDependencies): Shutdown {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let shuttingDown = false;

  return async (reason: string, initialExitCode = 0): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;

    logger.info(
      { reason },
      "Останавливаем воркер: новые задачи не берём, ждём текущие",
    );

    const forceExit = setTimeout(() => {
      logger.error(
        { timeoutMs },
        "Воркер не остановился за отведённое время — принудительный выход",
      );
      process.exit(1);
    }, timeoutMs);
    forceExit.unref();

    let exitCode = initialExitCode;

    try {
      // close() без force дожидается выполнения текущих задач.
      await deps.worker.close();
      logger.info("Текущие задачи завершены, закрываем соединения");

      await deps.closeQueue?.();

      if (deps.connection.status !== "end") {
        await deps.connection.quit().catch(() => {
          deps.connection.disconnect();
        });
      }

      await deps.db.$disconnect();
    } catch (error) {
      logger.error({ err: error }, "Ошибка при остановке воркера");
      exitCode = 1;
    } finally {
      clearTimeout(forceExit);
    }

    logger.info("Воркер импорта остановлен");
    process.exit(exitCode);
  };
}
