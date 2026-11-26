import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll } from "vitest";
import { resolveFromRepoRoot } from "../../src/lib/paths";
import { resolvePrismaCli } from "../helpers/prisma-cli";

/**
 * Изоляция интеграционных тестов импортёра (Этап 8b, Часть A):
 *
 * - временная БД импортёра (os.tmpdir(), применена `prisma migrate deploy`
 *   реальными миграциями);
 * - переменные окружения ДО импорта модулей;
 * - поднятый Redis по TEST_REDIS_URL (по умолчанию redis://127.0.0.1:6379) —
 *   если Redis недоступен, набор падает сразу с понятным сообщением;
 * - временная директория хранилища (LOCAL_UPLOAD_DIR);
 * - сетевой guard: только 127.0.0.1/localhost (fetch);
 * - удаление ключей своего Redis-префикса (catalog-test-<pid>) и временных файлов.
 */

const dbPath = path.join(
  os.tmpdir(),
  `kuklamarket-importer-test-${process.pid}-${Date.now()}.db`,
);
const uploadDir = path.join(os.tmpdir(), `kuklamarket-importer-uploads-${process.pid}`);

process.env.IMPORTER_DATABASE_URL = `file:${dbPath}`;
process.env.INTERNAL_API_SECRET = "importer-internal-secret-1234567890abcdef";
// Заглушка: воркер получает реальный URL фейкового сайта через env при запуске.
process.env.SITE_INTERNAL_URL = "http://127.0.0.1:41998";
process.env.STORAGE_DRIVER = "local";
process.env.LOCAL_UPLOAD_DIR = uploadDir;
process.env.SCRAPER_MODE = "stub";
process.env.IMAGE_ALLOW_PRIVATE_HOSTS = "true";
process.env.REDIS_QUEUE_PREFIX = `catalog-test-${process.pid}`;
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6379";

// Настоящие миграции на временной ББД импортёра.
execFileSync(
  "node",
  [
    resolvePrismaCli(resolveFromRepoRoot("mini-services/importer")),
    "migrate",
    "deploy",
    "--schema=prisma/schema.prisma",
  ],
  { stdio: "pipe", cwd: process.cwd() },
);

// Сетевой guard: только loopback (поддельный сайт/importer/сервер изображений).
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  assertLocal(input instanceof Request ? input.url : String(input));
  return realFetch(input, init);
};

function assertLocal(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Запрещён некорректный URL: ${url}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Запрещён протокол: ${parsed.protocol}`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!(host === "127.0.0.1" || host === "localhost" || host === "::1" || host.endsWith(".localhost"))) {
    throw new Error(`Запрещена сетевая ссылка в тестах импортёра: ${url}`);
  }
}

// Проверка доступности Redis: если недоступен — набор падает сразу.
const { default: IORedis } = await import("ioredis");
const redisCheck = new IORedis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379", {
  lazyConnect: true,
  connectTimeout: 2_500,
  retryStrategy: () => null,
});
try {
  await redisCheck.ping();
} catch {
  redisCheck.disconnect();
  throw new Error("Redis недоступен для интеграционных тестов — запустите bun run redis:start");
}
redisCheck.disconnect();

function removeTempFiles(): void {
  for (const filePath of [dbPath, `${dbPath}-journal`, `${dbPath}-wal`, `${dbPath}-shm`]) {
    try {
      fs.rmSync(filePath, { force: true });
    } catch {
      // Не мешаем уборке.
    }
  }
  fs.rmSync(uploadDir, { recursive: true, force: true });
}

afterAll(async () => {
  // Удаляем только ключи своего префикса catalog-test-<pid>.
  const redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";
  const redis = new IORedis(redisUrl, { lazyConnect: true, connectTimeout: 2_500 });
  try {
    const patterns = [`${process.env.REDIS_QUEUE_PREFIX}:*`, `${process.env.REDIS_QUEUE_PREFIX}*`];
    const keys = new Set<string>();
    for (const pattern of patterns) {
      for (const key of await redis.keys(pattern)) keys.add(key);
    }
    if (keys.size > 0) {
      await redis.del(...[...keys]);
    }
  } catch {
    // Redis мог отключиться — продолжаем уборку.
  } finally {
    await redis.quit().catch(() => redis.disconnect());
  }
  removeTempFiles();
});

process.on("exit", removeTempFiles);
