// Управление dev-Redis (Debian 13 в WSL2) из корня репозитория.
//
//   bun run redis:start   — запустить redis-server, keepalive и дождаться PONG
//   bun run redis:stop    — остановить redis-server и keepalive
//   bun run redis:status  — показать состояние сервиса, keepalive и PONG
//
// Зачем keepalive: WSL2 гасит дистрибутив по простою (проверено: ~75 с), и вместе
// с ним исчезает проброс 127.0.0.1:6379 в Windows — Node получает ECONNREFUSED,
// хотя Redis внутри WSL работает. `[wsl2] vmIdleTimeout` в WSL 3.0.5 не действует,
// поэтому VM удерживает фоновый процесс `sleep infinity` внутри Debian.
//
// PID keepalive хранится в .run/redis-keepalive.pid (каталог в .gitignore):
// повторный start переиспользует процесс, stop убивает именно его.
// Хост и порт берутся из REDIS_URL (по умолчанию redis://127.0.0.1:6379).

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const DISTRO = "Debian";
const DEFAULT_REDIS_URL = "redis://127.0.0.1:6379";
const KEEPALIVE_COMMAND = ["sleep", "infinity"] as const;
const KEEPALIVE_MARK = KEEPALIVE_COMMAND.join(" ");
const PID_DIR = path.resolve(process.cwd(), ".run");
const PID_FILE = path.join(PID_DIR, "redis-keepalive.pid");
const PONG_TIMEOUT_MS = 10_000;

interface RedisTarget {
  host: string;
  port: number;
  username?: string;
  password?: string;
}

function redisTarget(): RedisTarget {
  const raw = process.env.REDIS_URL?.trim() || DEFAULT_REDIS_URL;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Некорректный REDIS_URL: ${raw}`);
  }

  if (url.protocol !== "redis:" && url.protocol !== "rediss:") {
    throw new Error(`REDIS_URL должен начинаться с redis:// или rediss://: ${raw}`);
  }

  return {
    host: url.hostname || "127.0.0.1",
    port: url.port ? Number(url.port) : 6379,
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
  };
}

const wsl = (args: string[]): void => {
  execFileSync("wsl", ["-d", DISTRO, ...args], { stdio: "inherit" });
};

const wslQuiet = (args: string[]): string =>
  execFileSync("wsl", ["-d", DISTRO, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function service(action: "start" | "stop" | "status"): void {
  try {
    wsl(["-u", "root", "--", "service", "redis-server", action]);
  } catch (error) {
    // `service status` возвращает ненулевой код, если сервис остановлен.
    if (action !== "status") throw error;
  }
}

function keepalivePids(): string[] {
  try {
    return wslQuiet(["-u", "root", "--", "pgrep", "-f", KEEPALIVE_MARK]).split(/\s+/).filter(Boolean);
  } catch {
    return []; // pgrep возвращает 1, если процессов нет
  }
}

function readPidFile(): number | null {
  try {
    const raw = fs.readFileSync(PID_FILE, "utf8").trim();
    if (!/^\d+$/.test(raw)) return null;
    const pid = Number(raw);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function writePidFile(pid: number): void {
  fs.mkdirSync(PID_DIR, { recursive: true });
  fs.writeFileSync(PID_FILE, `${pid}\n`, "utf8");
}

function removePidFile(): void {
  try {
    fs.unlinkSync(PID_FILE);
  } catch {
    // Файла нет — нечего удалять.
  }
}

function pidAlive(pid: number): boolean {
  try {
    execFileSync("wsl", ["-d", DISTRO, "-u", "root", "--", "kill", "-0", String(pid)], {
      stdio: "ignore",
      timeout: 30_000,
    });
    return true;
  } catch {
    return false;
  }
}

/** Уже запущенный keepalive: сначала PID-файл, затем поиск по команде. */
function existingKeepalive(): number | null {
  const fromFile = readPidFile();
  if (fromFile && pidAlive(fromFile)) return fromFile;

  const pids = keepalivePids();
  const pid = pids.length > 0 ? Number(pids[0]) : Number.NaN;
  if (!Number.isInteger(pid) || pid <= 0) return null;

  writePidFile(pid);
  return pid;
}

function startKeepalive(): number | null {
  const existing = existingKeepalive();
  if (existing) return existing;

  const child = spawn("wsl", ["-d", DISTRO, "--", ...KEEPALIVE_COMMAND], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();

  // Ждём появления процесса: PID берём из pgrep, а не у wsl.exe.
  const started = Date.now();
  while (Date.now() - started < 15_000) {
    const pids = keepalivePids();
    const pid = pids.length > 0 ? Number(pids[0]) : Number.NaN;
    if (Number.isInteger(pid) && pid > 0) {
      writePidFile(pid);
      return pid;
    }
    sleepSync(300);
  }

  return null;
}

function stopKeepalive(): "killed" | "missing" | "failed" {
  const pid = readPidFile();

  if (pid !== null && pidAlive(pid)) {
    try {
      execFileSync("wsl", ["-d", DISTRO, "-u", "root", "--", "kill", "-TERM", String(pid)], {
        stdio: "ignore",
        timeout: 30_000,
      });
      removePidFile();
      return "killed";
    } catch {
      return "failed";
    }
  }

  // PID-файла нет, но keepalive мог остаться от старого запуска.
  const pids = keepalivePids();
  if (pids.length === 0) {
    removePidFile();
    return "missing";
  }

  try {
    execFileSync("wsl", ["-d", DISTRO, "-u", "root", "--", "pkill", "-f", KEEPALIVE_MARK], {
      stdio: "ignore",
      timeout: 30_000,
    });
    removePidFile();
    return "killed";
  } catch {
    return "failed";
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** RESP-команда: массив bulk-строк. */
function encodeCommand(args: string[]): string {
  return (
    `*${args.length}\r\n` +
    args.map((arg) => `$${Buffer.byteLength(arg)}\r\n${arg}\r\n`).join("")
  );
}

/** PING по TCP с AUTH (если в REDIS_URL есть пароль). */
function redisPing(target: RedisTarget, timeoutMs = 1_500): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: target.host, port: target.port });
    let data = "";
    let settled = false;

    const finish = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };

    socket.setTimeout(timeoutMs);

    socket.once("connect", () => {
      const auth = target.password
        ? encodeCommand(
            target.username ? ["AUTH", target.username, target.password] : ["AUTH", target.password],
          )
        : "";
      socket.write(auth + encodeCommand(["PING"]));
    });
    socket.on("data", (chunk) => {
      data += chunk.toString("utf8");
      if (data.includes("+PONG")) finish(true);
      else if (data.startsWith("-")) finish(false); // ошибка AUTH и т.п.
    });
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
    socket.once("close", () => finish(data.includes("+PONG")));
  });
}

async function waitForPong(target: RedisTarget, timeoutMs: number): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await redisPing(target)) return true;
    await sleep(300);
  }
  return false;
}

async function main(): Promise<void> {
  if (process.platform !== "win32") {
    console.error("redis-ctl: команда только для Windows/WSL");
    process.exitCode = 1;
    return;
  }

  const command = process.argv[2] ?? "start";
  const target = redisTarget();

  if (command === "start") {
    service("start");
    const keepalivePid = startKeepalive();
    const pong = await waitForPong(target, PONG_TIMEOUT_MS);

    console.log(
      keepalivePid
        ? `keepalive: pid ${keepalivePid} (\`${KEEPALIVE_MARK}\` в ${DISTRO}) — WSL не погасит VM по простою`
        : "keepalive: не удалось запустить — VM может погаснуть по простою",
    );
    console.log(`Redis ${target.host}:${target.port} — ${pong ? "PONG" : "PONG не получен"}`);

    if (!pong) {
      console.error(`Redis не ответил на PING за ${PONG_TIMEOUT_MS / 1_000} с`);
      process.exitCode = 1;
    }
    return;
  }

  if (command === "stop") {
    service("stop");
    const result = stopKeepalive();
    const pong = await redisPing(target);
    console.log(
      result === "killed"
        ? "keepalive: остановлен"
        : result === "missing"
          ? "keepalive: не запущен"
          : "keepalive: не удалось остановить",
    );
    console.log(`Redis ${target.host}:${target.port} — ${pong ? "всё ещё отвечает" : "остановлен"}`);
    if (result === "failed" || pong) process.exitCode = 1;
    return;
  }

  if (command === "status") {
    service("status");
    const pid = readPidFile();
    const alive = pid !== null && pidAlive(pid);
    console.log(
      alive
        ? `keepalive: работает (pid ${pid})`
        : "keepalive: не запущен — WSL погасит VM по простою",
    );
    console.log(`Redis ${target.host}:${target.port} — ${(await redisPing(target)) ? "доступен" : "недоступен"}`);
    return;
  }

  console.error(`Неизвестная команда: ${command}. Используйте start | stop | status.`);
  process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
