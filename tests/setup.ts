import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

/**
 * Изоляция тестов сайта (Этап 8b, Часть B):
 *
 * - временная БД (относительный файл из os.tmpdir()), применяемая настоящими
 *   миграциями сайта (`prisma migrate deploy --schema=prisma/schema.prisma`);
 *   рабочая dev.db (prisma/dev.db) не трогается;
 * - DATABASE_URL + ADMIN_* задаются ДО импорта кода приложения;
 * - сетевой guard: только 127.0.0.1/localhost (fetch). В тестах прокси
 *   `/api/importer/*` фейковый importer поднимается HTTP-сервером на
 *   127.0.0.1 (список запрещённых портов — как в импортёре, см. 8a).
 * - удаление временной БД в afterAll и при выходе процесса.
 */

const dbPath = path.join(
  os.tmpdir(),
  `kuklamarket-site-test-${process.pid}-${Date.now()}.db`,
);

process.env.DATABASE_URL = `file:${dbPath}`;
process.env.ADMIN_PASSWORD = "test-admin-password";
process.env.ADMIN_SESSION_SECRET = "test-admin-session-secret-1234567890";
process.env.INTERNAL_API_SECRET = "site-internal-secret-1234567890abcdef";
// Better Auth: подпись кук/токенов и базовый адрес для тестов
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-1234567890abcdef";
process.env.BETTER_AUTH_URL = "http://localhost:3000";
// Фейковый importer в тестах сайта — HTTP-сервер на 127.0.0.1 (тест-кейсы);
// порт закрыт — тест «503: importer недоступен» меняет его позже.
process.env.IMPORTER_URL = "http://127.0.0.1:41999";
// Фейковый orders по умолчанию закрыт: тесты с ним подменяют ORDERS_URL сами
process.env.ORDERS_URL ??= "http://127.0.0.1:41998";
// Фейковый purchasing по умолчанию закрыт: проверка остатков мягкая (fallback)
process.env.PURCHASING_URL ??= "http://127.0.0.1:41996";
(process.env as { NODE_ENV?: string }).NODE_ENV = "test";

// Настоящие миграции на временной БД.
execFileSync(
  "node",
  ["node_modules/prisma/build/index.js", "migrate", "deploy", "--schema=prisma/schema.prisma"],
  { stdio: "pipe", cwd: process.cwd() },
);

// Сетевой guard (фетч к реальным хостам не вызывает побочных эффектов).
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  assertAllowedUrl(input instanceof Request ? input.url : String(input));
  return realFetch(input, init);
};

function assertAllowedUrl(url: string): void {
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
  const allowed = host === "127.0.0.1" || host === "localhost" || host === "::1" || host.endsWith(".localhost");
  if (!allowed) {
    throw new Error(`Запрещена сетевая ссылка в тестах сайта: ${url}`);
  }
}

function removeTempDatabase(): void {
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    try {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    } catch {
      // Не мешаем уборке прочей активности — временный файл, система уберёт.
    }
  }
}

afterAll(removeTempDatabase);
process.on("exit", removeTempDatabase);
