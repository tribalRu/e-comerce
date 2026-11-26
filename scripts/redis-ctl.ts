// Управление dev-Redis (Debian 13 в WSL2) из корня репозитория.
//
//   bun run redis:start   — запустить redis-server, keepalive и дождаться PONG
//   bun run redis:stop    — остановить redis-server и keepalive
//   bun run redis:status  — показать состояние сервиса, keepalive и PONG
//
// Зачем keepalive: WSL2 приостанавливает (suspend) VM, если к дистрибутиву не
// подключено ни одной клиентской сессии (проверено: ~90–120 с простоя). После
// suspend ломается проброс 127.0.0.1:6379 в Windows: Redis внутри Debian
// отвечает на PONG, а Node на Windows получает ECONNREFUSED (BullMQ/ioredis).
// `[wsl2] vmIdleTimeout` в WSL 3.0.5 не помогает.
//
// Поэтому keepalive — это процесс на стороне Windows (`wsl.exe -d Debian --
// /bin/sleep infinity`): он держит открытой клиентскую WSL-сессию, и VM не
// засыпает. Процессы внутри Debian (systemd-юниты, `nohup`) для этого не
// годятся — они не считаются клиентской сессией.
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
const KEEPALIVE_COMMAND = ["/bin/sleep", "infinity"] as const;
const KEEPALIVE_MARK = KEEPALIVE_COMMAND.join(" ");
const PID_DIR = path.resolve(process.cwd(), ".run");
const PID_FILE = path.join(PID_DIR, "redis-keepalive.pid");
const PONG_TIMEOUT_MS = 10_000;
const KEEPALIVE_START_TIMEOUT_MS = 15_000;

interface RedisTarget {
  host: string;
  port: number;
  username?: string;
  password?: string;
}

interface WindowsProcess {
  pid: number;
  commandLine: string;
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

/** Список процессов wsl.exe на стороне Windows: нужны для поиска keepalive. */
function wslProcesses(): WindowsProcess[] {
  const script = [
    "Get-CimInstance Win32_Process -Filter \"Name='wsl.exe'\"",
    "| ForEach-Object { \"{0}`t{1}\" -f $_.ProcessId, $_.CommandLine }",
  ].join(" ");

  let output: string;
  try {
    output = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30_000,
    });
  } catch {
    return [];
  }

  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [pid, ...rest] = line.split("\t");
      return { pid: Number(pid), commandLine: rest.join("\t") };
    })
    .filter((item) => Number.isInteger(item.pid) && item.pid > 0);
}

/** Keepalive-холдеры: wsl.exe-сессии с `sleep infinity` для нашего дистрибутива. */
function keepaliveHolders(): WindowsProcess[] {
  return wslProcesses().filter(
    (item) => item.commandLine.includes(KEEPALIVE_MARK) && item.commandLine.includes(DISTRO),
  );
}

/** PID из файла можно убивать, только если он всё ещё наш wsl.exe-процесс. */
function isOurWslProcess(pid: number): boolean {
  return wslProcesses().some((item) => item.pid === pid && item.commandLine.includes(DISTRO));
}

/**
 * Живая WSL-сессия: процесс `sleep infinity` существует внутри Debian.
 *
 * Процесс на стороне Windows может остаться висеть после того, как сессия
 * WSL уже закрыта (например, после перезапуска сервера). Только наличие
 * процесса в Debian означает, что VM удерживается и проброс портов работает.
 */
function wslSessionAlive(): boolean {
  try {
    const output = execFileSync(
      "wsl",
      ["-d", DISTRO, "-u", "root", "--", "pgrep", "-f", KEEPALIVE_MARK],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 },
    );
    return output.trim().length > 0;
  } catch {
    return false; // pgrep возвращает 1, если процесса нет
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

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Уже запущенный keepalive.
 *
 * Холдером считается только wsl.exe-процесс на стороне Windows, у которого
 * внутри Debian действительно живёт `sleep infinity`. PID-файл — подсказка,
 * а не доказательство: PID мог переиспользовать сторонний процесс.
 */
function existingKeepalive(): number | null {
  const holders = keepaliveHolders();
  if (holders.length === 0) {
    removePidFile();
    return null;
  }

  if (!wslSessionAlive()) {
    // Процесс на Windows есть, но сессия WSL уже закрыта — холдер бесполезен.
    return null;
  }

  const fromFile = readPidFile();
  const pid = fromFile && holders.some((item) => item.pid === fromFile) ? fromFile : holders[0].pid;
  writePidFile(pid);
  return pid;
}

function startKeepalive(): number | null {
  const existing = existingKeepalive();
  if (existing) return existing;

  // Держатель — клиентская WSL-сессия на стороне Windows. `detached` + `unref`
  // позволяют ему пережить завершение запускающего процесса (`bun run
  // redis:start`), иначе VM снова засыпает и Windows теряет проброс 6379.
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn("wsl", ["-d", DISTRO, "--", ...KEEPALIVE_COMMAND], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
  } catch {
    return null;
  }
  child.unref();

  const started = Date.now();
  while (Date.now() - started < KEEPALIVE_START_TIMEOUT_MS) {
    const holders = keepaliveHolders();
    if (holders.length > 0 && wslSessionAlive()) {
      writePidFile(holders[0].pid);
      return holders[0].pid;
    }
    sleepSync(300);
  }

  return null;
}

function stopKeepalive(): "killed" | "missing" | "failed" {
  const targets = new Set<number>();

  for (const holder of keepaliveHolders()) targets.add(holder.pid);

  // PID из файла берём только если процесс всё ещё наш (PID мог переиспользовать
  // сторонний процесс — убивать его нельзя).
  const fromFile = readPidFile();
  if (fromFile !== null && isOurWslProcess(fromFile)) targets.add(fromFile);

  let failed = false;
  for (const pid of targets) {
    if (!processAlive(pid)) continue;
    try {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", timeout: 30_000 });
    } catch {
      failed = true;
    }
  }

  // Подчищаем возможный «хвост» сессии внутри Debian.
  try {
    execFileSync("wsl", ["-d", DISTRO, "-u", "root", "--", "pkill", "-f", KEEPALIVE_MARK], {
      stdio: "ignore",
      timeout: 30_000,
    });
  } catch {
    // pgrep/pkill возвращает 1, если процесса нет — это не ошибка.
  }

  removePidFile();
  if (targets.size === 0) return "missing";
  return failed ? "failed" : "killed";
}

/** Состояние WSL-дистрибутива: Running / Stopped (Stopped = VM уснула). */
function distroState(): string {
  try {
    // `wsl --list` пишет в пайп UTF-16LE без BOM — декодируем явно.
    const buffer = execFileSync("wsl", ["--list", "--verbose"], {
      encoding: "buffer",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30_000,
    });
    const output = buffer.toString("utf16le");
    // Строка дистрибутива может начинаться с `*` (дистрибутив по умолчанию).
    const line = output
      .split(/\r?\n/)
      .map((item) => item.trim())
      .find((item) => item.split(/\s+/).includes(DISTRO));
    if (!line) return "неизвестно";
    const parts = line.split(/\s+/);
    const index = parts.indexOf(DISTRO);
    return parts[index + 1] ?? "неизвестно";
  } catch {
    return "неизвестно";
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
        ? `keepalive: pid ${keepalivePid} (wsl.exe \`${KEEPALIVE_MARK}\`) — WSL-сессия держит VM, проброс 6379 не пропадёт`
        : "keepalive: не удалось запустить — WSL может уснуть и отключить проброс 6379",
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
    // Холдер считается рабочим только если он есть на стороне Windows И
    // внутри Debian живёт его `sleep infinity` (иначе сессия уже закрыта).
    const pid = existingKeepalive();
    const session = wslSessionAlive();
    console.log(
      pid
        ? `keepalive: работает (pid ${pid}), WSL-сессия жива`
        : session
          ? "keepalive: сессия WSL жива, но холдер на Windows не найден"
          : "keepalive: не запущен — WSL уснёт и отключит проброс 6379",
    );
    console.log(`WSL ${DISTRO}: ${distroState()}`);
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
