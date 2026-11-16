// Управление dev-Redis (Debian 13 в WSL2) из корня репозитория.
//
//   bun run redis:start   — запустить redis-server и удерживать WSL-дистрибутив живым
//   bun run redis:stop    — остановить redis-server и убрать keepalive
//   bun run redis:status  — показать состояние сервиса и доступность порта
//
// Зачем keepalive: WSL2 гасит дистрибутив по простою (проверено: ~75 с), и вместе
// с ним исчезает проброс 127.0.0.1:6379 в Windows — Node получает ECONNREFUSED,
// хотя Redis внутри WSL работает. `[wsl2] vmIdleTimeout` в WSL 3.0.5 не действует,
// поэтому VM удерживает фоновый процесс `sleep infinity` внутри Debian.

import { execFileSync, spawn } from "node:child_process";
import net from "node:net";

const DISTRO = "Debian";
const HOST = "127.0.0.1";
const PORT = 6379;
const KEEPALIVE_COMMAND = "sleep infinity";
const KEEPALIVE_MARK = KEEPALIVE_COMMAND;

const wsl = (args: string[]): void => {
  execFileSync("wsl", ["-d", DISTRO, ...args], { stdio: "inherit" });
};

const wslQuiet = (args: string[]): string =>
  execFileSync("wsl", ["-d", DISTRO, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function service(action: "start" | "stop" | "status"): void {
  wsl(["-u", "root", "--", "service", "redis-server", action]);
}

function keepalivePids(): string[] {
  try {
    return wslQuiet(["-u", "root", "--", "pgrep", "-f", KEEPALIVE_MARK]).split(/\s+/).filter(Boolean);
  } catch {
    return []; // pgrep возвращает 1, если процессов нет
  }
}

async function startKeepalive(): Promise<string | null> {
  const existing = keepalivePids();
  if (existing.length > 0) return existing[0];

  const child = spawn("wsl", ["-d", DISTRO, "--", ...KEEPALIVE_COMMAND.split(" ")], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();

  // Процесс появляется не мгновенно: ждём, пока pgrep увидит его внутри Debian.
  const started = Date.now();
  while (Date.now() - started < 15_000) {
    const pids = keepalivePids();
    if (pids.length > 0) return pids[0];
    await sleep(300);
  }
  return null;
}

function stopKeepalive(): boolean {
  try {
    execFileSync("wsl", ["-d", DISTRO, "-u", "root", "--", "pkill", "-f", KEEPALIVE_MARK], {
      stdio: "ignore",
      timeout: 30_000,
    });
    return true;
  } catch {
    return false;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Проверяет TCP-доступность Redis так, как её видит Node на Windows. */
function portOpen(timeoutMs = 1_500): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: HOST, port: PORT });
    const done = (result: boolean): void => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

async function waitForPort(timeoutMs: number): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await portOpen()) return true;
    await sleep(500);
  }
  return false;
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? "start";

  if (command === "start") {
    service("start");
    const keepalivePid = await startKeepalive();
    const open = await waitForPort(30_000);

    console.log(
      keepalivePid
        ? `keepalive: pid ${keepalivePid} (\`${KEEPALIVE_COMMAND}\` в ${DISTRO}) — WSL не погасит VM по простою`
        : `keepalive: не удалось запустить — VM может погаснуть по простою (порт ${HOST}:${PORT} при этом ${open ? "доступен" : "недоступен"})`,
    );
    console.log(`Redis ${HOST}:${PORT} — ${open ? "доступен" : "НЕДОСТУПЕН"}`);
    process.exitCode = open ? 0 : 1;
    return;
  }

  if (command === "stop") {
    service("stop");
    const stopped = stopKeepalive();
    console.log(stopped ? "keepalive: остановлен" : "keepalive: не запущен");
    console.log(`Redis ${HOST}:${PORT} — ${(await portOpen()) ? "всё ещё доступен" : "остановлен"}`);
    return;
  }

  if (command === "status") {
    service("status");
    const pids = keepalivePids();
    console.log(`keepalive: ${pids.length > 0 ? `работает (pid ${pids.join(", ")})` : "не запущен — WSL погасит VM по простою"}`);
    console.log(`Redis ${HOST}:${PORT} — ${(await portOpen()) ? "доступен" : "недоступен"}`);
    return;
  }

  console.error(`Неизвестная команда: ${command}. Ожидается start | stop | status.`);
  process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
