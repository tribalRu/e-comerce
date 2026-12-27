// Изоляция окружения тестов purchasing:
// - временная SQLite в os.tmpdir() (рабочая purchasing.db не трогается);
// - настоящие миграции purchasing на этой БД;
// - сеть только localhost;
// - дефолты env для HMAC и админки.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "purchasing-vitest-"));
const dbPath = path.join(tempRoot, "vitest.db");
process.env.PURCHASING_DATABASE_URL = `file:${dbPath}`;
process.env.INTERNAL_API_SECRET ??= "vitest-internal-secret-0123456789abcdef";
process.env.ADMIN_PASSWORD ??= "vitest-admin-password";
process.env.ADMIN_SESSION_SECRET ??= "vitest-admin-session-secret-0123456789";
process.env.SITE_INTERNAL_URL ??= "http://127.0.0.1:3000";

const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Запрещён некорректный URL: ${url}`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!(host === "localhost" || host === "127.0.0.1" || host === "::1")) {
    throw new Error(`Запрещён исходящий сетевой запрос в тестах purchasing: ${url}`);
  }
  return realFetch(input, init);
};

const purchasingRoot = path.resolve(__dirname, "..");
const prismaCli = path.join(purchasingRoot, "../../node_modules/prisma/build/index.js");
const migrate = spawnSync(
  process.execPath,
  [prismaCli, "migrate", "deploy", "--schema=prisma/schema.prisma"],
  { cwd: purchasingRoot, env: process.env, stdio: "pipe" },
);
if (migrate.status !== 0) {
  throw new Error(
    `migrate deploy failed (status ${migrate.status}):\n${String(migrate.stdout)}\n${String(migrate.stderr)}`,
  );
}

function removeTempDatabase(): void {
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    try {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    } catch {
      // временный файл, система уберёт
    }
  }
}

process.on("exit", removeTempDatabase);
