// Ретеншн: лимит хранения импортов и уборка сырых ответов скраперов.

import { mkdirSync, writeFileSync, utimesSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: {
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    IMPORT_RETENTION_COUNT: 200,
    IMPORT_LOG_RETENTION_DAYS: 30,
  },
  findMany: vi.fn(),
  deleteMany: vi.fn(),
}));

vi.mock("../../src/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/env")>();
  return { ...actual, env: mocks.env };
});

vi.mock("../../src/lib/db", () => ({
  db: {
    import: { findMany: mocks.findMany, deleteMany: mocks.deleteMany },
  },
}));

import { pruneImports, pruneScraperLogs } from "../../src/worker/retention";

beforeEach(() => {
  mocks.env.IMPORT_RETENTION_COUNT = 200;
  mocks.env.IMPORT_LOG_RETENTION_DAYS = 30;
  mocks.findMany.mockReset();
  mocks.deleteMany.mockReset().mockResolvedValue({ count: 0 });
});

describe("pruneImports", () => {
  it("удаляет завершённые импорты сверх лимита, повторно проверяя статус", async () => {
    mocks.env.IMPORT_RETENTION_COUNT = 2;
    mocks.findMany.mockResolvedValue([
      { id: 4 },
      { id: 3 },
      { id: 2 },
      { id: 1 },
    ]);
    mocks.deleteMany.mockResolvedValue({ count: 2 });

    const deleted = await pruneImports();

    expect(deleted).toBe(2);
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: {
        id: { in: [2, 1] },
        // Защита от гонки: ушедший в processing импорт не удаляется.
        status: { in: ["completed", "failed"] },
      },
    });
  });

  it("в пределах лимита ничего не удаляется", async () => {
    mocks.env.IMPORT_RETENTION_COUNT = 2;
    mocks.findMany.mockResolvedValue([{ id: 2 }, { id: 1 }]);

    const deleted = await pruneImports();

    expect(deleted).toBe(0);
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it("pending/processing не участвуют в отборе", async () => {
    mocks.env.IMPORT_RETENTION_COUNT = 2;
    mocks.findMany.mockResolvedValue([{ id: 3 }]);

    await pruneImports();

    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: { in: ["completed", "failed"] } },
      }),
    );
  });
});

describe("pruneScraperLogs", () => {
  const logsRoot = path.join(tmpdir(), `kukla-retention-${Date.now()}`);

  beforeEach(() => {
    mkdirSync(path.join(logsRoot, "mattel"), { recursive: true });
    mkdirSync(path.join(logsRoot, "amazon"), { recursive: true });

    const oldFile = path.join(logsRoot, "mattel", "old.json");
    const freshFile = path.join(logsRoot, "mattel", "fresh.json");
    const amazonFile = path.join(logsRoot, "amazon", "old-amazon.json");
    writeFileSync(oldFile, "{}");
    writeFileSync(freshFile, "{}");
    writeFileSync(amazonFile, "{}");

    const monthAgo = new Date(Date.now() - 40 * 86_400_000);
    utimesSync(oldFile, monthAgo, monthAgo);
    utimesSync(amazonFile, monthAgo, monthAgo);
  });

  afterEach(() => {
    rmSyncLocal(logsRoot);
  });

  it("удаляет файлы старше IMPORT_LOG_RETENTION_DAYS во всех каталогах источников", async () => {
    const deleted = await pruneScraperLogs(logsRoot);

    expect(deleted).toBe(2);
    expect(existsSync(path.join(logsRoot, "mattel", "old.json"))).toBe(false);
    expect(existsSync(path.join(logsRoot, "mattel", "fresh.json"))).toBe(true);
    expect(existsSync(path.join(logsRoot, "amazon", "old-amazon.json"))).toBe(false);
  });

  it("IMPORT_LOG_RETENTION_DAYS=0 отключает уборку", async () => {
    mocks.env.IMPORT_LOG_RETENTION_DAYS = 0;

    const deleted = await pruneScraperLogs(logsRoot);

    expect(deleted).toBe(0);
    expect(existsSync(path.join(logsRoot, "mattel", "old.json"))).toBe(true);
  });
});

function rmSyncLocal(dir: string): void {
  // node:fs rmSync (recursive) — отдельная функция, чтобы не путать с моками.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("node:fs").rmSync(dir, { recursive: true, force: true });
}
