import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Worker — условная регистрация IPC-хендлера (Этап 8b, п.3):
 * - без WORKER_ENABLE_IPC_SHUTDOWN — не регистрируется;
 * - NODE_ENV=production — не регистрируется даже с переменной;
 * - с переменной + process.send — регистрируется, инородные сообщения игнорируются.
 *
 * Модуль имеет side effects (main()), поэтому импортируем через vi.resetModules.
 */

const shutdownSpy = vi.fn(async () => undefined);

vi.mock("../../../src/lib/db", () => ({ db: new Proxy({}, { get: () => vi.fn(async () => undefined) }) }));
vi.mock("../../../src/lib/storage", () => ({ getStorage: () => ({ ping: async () => undefined }) }));
vi.mock("../../../src/lib/queue", () => ({
  QUEUE_NAME: "scrape",
  QUEUE_PREFIX: "catalog",
  createRedisConnection: () => ({}),
  closeScrapeQueue: vi.fn(),
  enqueueImport: vi.fn(async () => ({ enqueued: false, previousState: "absent" })),
  getImportJobState: vi.fn(async () => "absent"),
  isQueuedJobState: () => false,
}));
vi.mock("../../../src/worker/processor", () => ({ processImport: vi.fn() }));
vi.mock("../../../src/lib/scrapers", () => ({ checkYouLoveItRuntime: () => ({ available: true }) }));
vi.mock("../../../src/worker/shutdown", () => ({ registerShutdown: () => shutdownSpy }));

function messageListeners(): number {
  return process.listeners("message").length;
}

async function importWorker(): Promise<void> {
  vi.resetModules();
  await import("../../../src/worker/index");
}

describe("worker/index — IPC shutdown registration", () => {
  beforeEach(() => {
    shutdownSpy.mockClear();
    (process as unknown as { send?: () => void }).send = undefined;
  });

  // NODE_ENV в типах Node объявлен readonly — меняем через vi.stubEnv,
  // чтобы окружение восстановилось после каждого теста.
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("не регистрирует handler, если WORKER_ENABLE_IPC_SHUTDOWN не выставлен", async () => {
    const before = messageListeners();
    delete process.env.WORKER_ENABLE_IPC_SHUTDOWN;
    (process as unknown as { send?: () => void }).send = () => undefined;
    await importWorker();
    expect(messageListeners()).toBe(before);
  });

  it("не регистрирует handler в NODE_ENV=production даже с WORKER_ENABLE_IPC_SHUTDOWN=1", async () => {
    const before = messageListeners();
    process.env.WORKER_ENABLE_IPC_SHUTDOWN = "1";
    vi.stubEnv("NODE_ENV", "production");
    (process as unknown as { send?: () => void }).send = () => undefined;
    await importWorker();
    expect(messageListeners()).toBe(before);
    vi.stubEnv("NODE_ENV", "development");
  });

  it("регистрирует handler с WORKER_ENABLE_IPC_SHUTDOWN=1 и process.send; игнорирует инородные сообщения", async () => {
    const before = messageListeners();
    process.env.WORKER_ENABLE_IPC_SHUTDOWN = "1";
    vi.stubEnv("NODE_ENV", "development");
    (process as unknown as { send?: () => void }).send = () => undefined;
    await importWorker();
    expect(messageListeners()).toBe(before + 1);

    const listener = process.listeners("message").at(-1);
    expect(listener).toBeTypeOf("function");
    const emit = listener as (message: unknown) => void;
    emit({ type: "something-else" });
    expect(shutdownSpy).not.toHaveBeenCalled();
    emit("garbage");
    expect(shutdownSpy).not.toHaveBeenCalled();
    emit({ type: "shutdown" });
    expect(shutdownSpy).toHaveBeenCalledWith("ipc");
  });
});

