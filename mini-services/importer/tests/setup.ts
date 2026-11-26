/**
 * Изоляция окружения для тестов импортёра.
 *
 * Должен выполняться до импортов модулей src (vitest setupFiles).
 *
 * 1. Падение при запуске, если в окружении указаны DATABASE_URL или
 *    IMPORTER_DATABASE_URL на prisma/dev.db / prisma/importer.db
 *    рабочих каталогов.
 * 2. Временная БД в os.tmpdir() по абсолютному пути.
 * 3. Redis-префикс catalog-test-<pid>.
 * 4. Отказ в любых исходящих походах (fetch/undici request) кроме
 *    127.0.0.1 / localhost / ::1 — через helpers/network.
 * 5. Дефолты для env-переменных, необходимых парсингу env.ts.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveFromRepoRoot } from "../src/lib/paths";

// --- 1. Запрет на рабочие БД ----------------------------------------------

// Рабочие БД: сайт — dev.db (корень и путь prisma/dev.db), импортёр — prisma/importer.db.
const WORKING_DBS = ["dev.db", "prisma/dev.db", "prisma/importer.db"];

for (const key of ["DATABASE_URL", "IMPORTER_DATABASE_URL"] as const) {
  const value = process.env[key];
  if (typeof value !== "string" || value.trim() === "") continue;

  const resolved = resolveFromRepoRoot(value.replace(/^file:/, ""));
  const normalized = resolved.replace(/[\\/]/g, "/");

  if (WORKING_DBS.some((marker) => normalized.endsWith(marker))) {
    throw new Error(
      `Использование рабочей БД ${key}=${value} запрещено в тестах; ` +
        "тестовая БД создаётся в окружении автоматически",
    );
  }
}

// --- 2. Временная БД + 3. Префикс Redis ----------------------------------

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "importer-vitest-"));
const databaseUrl = `file:${path.join(tempRoot, "vitest.db")}?connection_limit=1&socket_timeout=5`;

process.env.IMPORTER_DATABASE_URL ??= databaseUrl;
process.env.REDIS_QUEUE_PREFIX ??= `catalog-test-${process.pid}`;

// --- 4. Запрет исходящей сети (кроме 127.0.0.1/localhost/::1) -------------

const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  assertLocalUrl(input instanceof Request ? input.url : String(input));
  return realFetch(input, init);
};

function assertLocalUrl(url: string): void {
  if (!isLocalUrl(url)) {
    throw new Error(`Запрещён исходящий сетевой запрос в unit-тестах: ${url}`);
  }
}

export function isLocalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return (
      host === "localhost" ||
      host === "::1" ||
      host === "0.0.0.0" ||
      /^127\./.test(host)
    );
  } catch {
    return false;
  }
}

// --- 5. Дефолты env -------------------------------------------------------

// Tests и setup используют относительные пути к src (так как vitest в этом
// окружении не разворачивает tsconfig paths, а алиас не работает —
// все модули импортера используют именно относительные пути).

// Применяем реальные миграции importer к временной БД (migrate deploy —
// идемпотентно; тестовые БД остаются своими, но используют продуктивную схему).
import { spawnSync } from "node:child_process";
import { resolvePrismaCli } from "./helpers/prisma-cli";
const importerRoot = resolveFromRepoRoot("mini-services/importer");
const prismaCli = resolvePrismaCli(importerRoot);
const migrateDeploy = spawnSync(
  process.execPath,
  [prismaCli, "migrate", "deploy", "--schema=prisma/schema.prisma"],
  { cwd: importerRoot, env: process.env, stdio: "pipe" },
);
if (migrateDeploy.status !== 0) {
  throw new Error(
    `migrate deploy failed (status ${migrateDeploy.status}):\n${String(migrateDeploy.stdout)}\n${String(migrateDeploy.stderr)}`,
  );
}

const envMutable = process.env as { NODE_ENV?: string };
envMutable.NODE_ENV = envMutable.NODE_ENV ?? "test";
process.env.REDIS_URL ??= "redis://127.0.0.1:6379/0";
process.env.INTERNAL_API_SECRET ??= "vitest-internal-secret-0123456789abcdef";
process.env.SITE_INTERNAL_URL ??= "http://127.0.0.1:3000";
process.env.SCRAPER_MODE = process.env.NODE_ENV === "production" ? process.env.SCRAPER_MODE : "stub";
