import type { Worker } from "bullmq";
import type IORedis from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Graceful shutdown воркера — `src/worker/shutdown.ts`.
 *
 * В интеграционных тестах shutdown проверяется через реальный процесс
 * (IPC-сообщение), но код в дочернем процессе в отчёт покрытия не попадает.
 * Здесь проверяется порядок закрытия ресурсов, код выхода и поведение при
 * таймауте.
 */

import { registerShutdown, type ShutdownDependencies } from "../../../src/worker/shutdown";

function fakeDeps(overrides: Partial<ShutdownDependencies> = {}): ShutdownDependencies {
  const worker = { close: vi.fn(async () => undefined) };
  const connection = {
    status: "ready",
    quit: vi.fn(async () => "OK"),
    disconnect: vi.fn(),
  };
  const db = { $disconnect: vi.fn(async () => undefined) };

  return {
    worker: worker as unknown as Worker,
    connection: connection as unknown as IORedis,
    db,
    closeQueue: vi.fn(async () => undefined),
    ...overrides,
  } as ShutdownDependencies;
}

let exitSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  exitSpy = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
});

afterEach(() => {
  vi.useRealTimers();
  exitSpy.mockRestore();
});

describe("worker/shutdown — registerShutdown", () => {
  it("закрывает воркер, очередь, Redis и Prisma в правильном порядке", async () => {
    const order: string[] = [];
    const worker = {
      close: vi.fn(async () => {
        order.push("worker");
      }),
    };
    const connection = {
      status: "ready",
      quit: vi.fn(async () => {
        order.push("redis");
        return "OK";
      }),
      disconnect: vi.fn(),
    };
    const db = {
      $disconnect: vi.fn(async () => {
        order.push("db");
      }),
    };
    const closeQueue = vi.fn(async () => {
      order.push("queue");
    });

    const shutdown = registerShutdown({
      worker: worker as unknown as Worker,
      connection: connection as unknown as IORedis,
      db,
      closeQueue,
    });

    await shutdown("test");

    expect(order).toEqual(["worker", "queue", "redis", "db"]);
    expect(exitSpy).toHaveBeenCalledWith(0);
  });

  it("не выполняет остановку повторно", async () => {
    const deps = fakeDeps();
    const shutdown = registerShutdown(deps);

    await shutdown("first");
    await shutdown("second");

    expect(deps.worker.close).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledTimes(1);
  });

  it("передаёт заданный код выхода", async () => {
    const shutdown = registerShutdown(fakeDeps());

    await shutdown("ошибка", 3);

    expect(exitSpy).toHaveBeenCalledWith(3);
  });

  it("не закрывает Redis через quit, если соединение уже завершено", async () => {
    const deps = fakeDeps();
    const connection = deps.connection as unknown as {
      status: string;
      quit: ReturnType<typeof vi.fn>;
    };
    connection.status = "end";

    const shutdown = registerShutdown(deps);
    await shutdown("test");

    expect(connection.quit).not.toHaveBeenCalled();
  });

  it("переходит к disconnect, если quit не удался", async () => {
    const deps = fakeDeps();
    const connection = deps.connection as unknown as {
      quit: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    };
    connection.quit.mockRejectedValue(new Error("connection closed"));

    const shutdown = registerShutdown(deps);
    await shutdown("test");

    expect(connection.disconnect).toHaveBeenCalled();
  });

  it("завершается с кодом 1, если закрытие ресурсов упало", async () => {
    const worker = {
      close: vi.fn(async () => {
        throw new Error("close failed");
      }),
    };
    const shutdown = registerShutdown(
      fakeDeps({ worker: worker as unknown as Worker }),
    );

    await shutdown("test");

    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("принудительно выходит, если остановка не уложилась в таймаут", async () => {
    vi.useFakeTimers();
    const worker = {
      close: () => new Promise<void>(() => undefined),
    };

    const shutdown = registerShutdown(
      fakeDeps({ worker: worker as unknown as Worker, timeoutMs: 50 }),
    );

    // close() не резолвится никогда — как и при зависшем воркере. В реальном
    // процессе на этом месте срабатывает process.exit(1), поэтому промис не
    // ждём: проверяем сам принудительный выход.
    void shutdown("test");
    await vi.advanceTimersByTimeAsync(60);

    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});
