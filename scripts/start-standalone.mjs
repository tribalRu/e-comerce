// Кроссплатформенный запуск production-сборки Next.js (output: "standalone").
// Заменяет `NODE_ENV=production bun .next/standalone/server.js`.
//
// PORT и HOSTNAME берутся из окружения; по умолчанию 3000 и 127.0.0.1.
// В production сборка выполняется на самом Debian-сервере: только там есть
// нативный движок Prisma для debian-openssl-3.0.x.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const server = path.join(process.cwd(), ".next", "standalone", "server.js");

if (!existsSync(server)) {
  console.error(
    `start-standalone: не найден ${server}. Выполните bun run build (на целевом сервере).`,
  );
  process.exit(1);
}

const env = {
  ...process.env,
  NODE_ENV: process.env.NODE_ENV ?? "production",
  PORT: process.env.PORT ?? "3000",
  HOSTNAME: process.env.HOSTNAME ?? "127.0.0.1",
};

console.log(`start-standalone: http://${env.HOSTNAME}:${env.PORT}`);

const child = spawn(process.execPath, [server], { stdio: "inherit", env });

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}

child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
