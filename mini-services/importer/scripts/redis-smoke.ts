// ВРЕМЕННЫЙ смоук-тест BullMQ на настоящем Redis (dev: Redis 8 в WSL2 Debian 13).
// Запуск из каталога mini-services/importer:  bun scripts/redis-smoke.ts
//
// Проверяет 7 сценариев из задачи «перевод dev на настоящий Redis»:
//   1. PING / версия / CONFIG (maxmemory-policy, appendonly)
//   2. задача smoke-1 добавляется и обрабатывается Worker
//   3. ретраи: 3 попытки, exponential backoff 1000 мс
//   4. повторный add с тем же jobId не создаёт дубль
//   5. продюсер с enableOfflineQueue:false падает быстрее 2 с при остановленном Redis
//   6. задача с delay 5 с переживает рестарт Redis
//   7. Worker с maxRetriesPerRequest:null переживает рестарт и продолжает работу
//
// Управляет сервисом через `wsl -d Debian -u root -- service redis-server ...`.
// После прогона очищает очередь и ключи префикса catalog-smoke.

import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { appendFileSync } from "node:fs";
import IORedis from "ioredis";
import { Queue, Worker, type Job } from "bullmq";

const REDIS_URL = process.env.REDIS_URL?.trim() || "redis://127.0.0.1:6379";

function parseRedisUrl(raw: string): { host: string; port: number; username?: string; password?: string } {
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

const target = parseRedisUrl(REDIS_URL);
const HOST = target.host;
const PORT = target.port;
const AUTH = target.password ? { username: target.username, password: target.password } : {};
const PREFIX = "catalog-smoke";
const QUEUE_NAME = "smoke-test";
const REDIS_SERVICE_ARGS = ["-d", "Debian", "-u", "root", "--", "service", "redis-server"] as const;

type Row = { n: number; name: string; ok: boolean; detail: string };
const rows: Row[] = [];

// WSL2 гасит дистрибутив по простою (~60 c) и вместе с ним — проброс порта
// 127.0.0.1:6379 в Windows. Поэтому на время теста держим VM живой отдельным
// процессом `sleep`, иначе Node получит ECONNREFUSED при живом Redis внутри WSL.
const KEEPALIVE_SECONDS = 1_800;
let keepalive: ChildProcess | null = null;

function startKeepalive(): void {
  execFileSync("wsl", ["-d", "Debian", "--", "true"], { stdio: "pipe", timeout: 120_000 });
  keepalive = spawn("wsl", ["-d", "Debian", "--", "sleep", String(KEEPALIVE_SECONDS)], {
    stdio: "ignore",
    windowsHide: true,
  });
}

function stopKeepalive(): void {
  try {
    execFileSync("wsl", ["-d", "Debian", "-u", "root", "--", "pkill", "-f", `sleep ${KEEPALIVE_SECONDS}`], {
      stdio: "pipe",
      timeout: 30_000,
    });
  } catch {
    // уже завершён — не страшно
  }
  keepalive?.kill();
  keepalive = null;
}

function record(n: number, name: string, ok: boolean, detail: string): void {
  rows.push({ n, name, ok, detail });
  const line = `${ok ? "OK  " : "FAIL"} [${n}] ${name} — ${detail}`;
  console.log(line);
  if (process.env.SMOKE_LOG) appendFileSync(process.env.SMOKE_LOG, `${line}\n`);
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function redisService(action: "start" | "stop" | "restart"): number {
  const started = Date.now();
  execFileSync("wsl", [...REDIS_SERVICE_ARGS, action], { stdio: "pipe", timeout: 60_000 });
  return Date.now() - started;
}

async function waitFor<T>(
  check: () => Promise<T | null | undefined>,
  timeoutMs: number,
  intervalMs = 200,
): Promise<T | null> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await check();
      if (value) return value;
    } catch {
      // во время рестарта Redis команды закономерно падают — просто пробуем снова
    }
    await sleep(intervalMs);
  }
  return null;
}

async function main(): Promise<void> {
  startKeepalive();
  await sleep(2_000); // дать WSL поднять дистрибутив и проброс порта

  // Контрольное подключение: переподключается само (для опроса готовности).
  const ctl = new IORedis({
    host: HOST,
    port: PORT,
    ...AUTH,
    maxRetriesPerRequest: 1,
    connectTimeout: 3_000,
    lazyConnect: false,
  });
  ctl.on("error", () => {});

  if (!(await waitFor(async () => (await ctl.ping()) === "PONG", 60_000, 500))) {
    throw new Error("Redis недоступен с Windows на 127.0.0.1:6379 — проверьте `bun run redis:status`");
  }

  const processed: { id: string; name: string; at: number; attemptsMade: number }[] = [];
  const failures: { id: string; attempt: number; at: number; reason: string }[] = [];
  const workerErrors: string[] = [];

  const connection = { host: HOST, port: PORT, ...AUTH, maxRetriesPerRequest: null as null };
  const queue = new Queue(QUEUE_NAME, { connection, prefix: PREFIX });
  queue.on("error", (error: Error) => workerErrors.push(`queue: ${error.message}`));

  const worker = new Worker(
    QUEUE_NAME,
    async (job: Job) => {
      processed.push({
        id: String(job.id),
        name: job.name,
        at: Date.now(),
        attemptsMade: job.attemptsMade,
      });

      if (job.name === "retry") {
        // Первые две попытки падают, третья (attemptsMade === 2) успешна.
        if (job.attemptsMade < 2) throw new Error(`сбой попытки №${job.attemptsMade + 1}`);
        return { attemptsMade: job.attemptsMade };
      }
      return { ok: true };
    },
    { connection, prefix: PREFIX, concurrency: 1 },
  );
  worker.on("error", (error: Error) => workerErrors.push(`worker: ${error.message}`));
  worker.on("failed", (job: Job | undefined, error: Error) => {
    failures.push({
      id: String(job?.id ?? "?"),
      attempt: job?.attemptsMade ?? -1,
      at: Date.now(),
      reason: error.message,
    });
  });

  const processedTimes = (id: string): number[] =>
    processed.filter((item) => item.id === id).map((item) => item.at);

  try {
    await worker.waitUntilReady();

    // --- 1. PING, версия, CONFIG -------------------------------------------
    const pong = await ctl.ping();
    const info = await ctl.info("server");
    const version = /redis_version:(\S+)/.exec(info)?.[1] ?? "?";
    const mode = /redis_mode:(\S+)/.exec(info)?.[1] ?? "?";
    const policy = String((await ctl.config("GET", "maxmemory-policy"))[1]);
    const appendonly = String((await ctl.config("GET", "appendonly"))[1]);
    const os = /os:([^\r\n]+)/.exec(info)?.[1]?.trim() ?? "?";
    record(
      1,
      "PING / версия / CONFIG",
      pong === "PONG" && policy === "noeviction" && appendonly === "yes",
      `PING=${pong}, redis_version=${version}, redis_mode=${mode}, maxmemory-policy=${policy}, appendonly=${appendonly}, os=${os}`,
    );

    // --- 2. Базовая задача --------------------------------------------------
    await queue.add("basic", { n: 1 }, { jobId: "smoke-1" });
    const basic = await waitFor(async () => {
      const job = await queue.getJob("smoke-1");
      if (!job) return null;
      return (await job.getState()) === "completed" ? job : null;
    }, 20_000);
    record(
      2,
      "Задача smoke-1 добавлена и обработана",
      Boolean(basic) && processedTimes("smoke-1").length === 1,
      basic
        ? `state=completed, попыток=${processedTimes("smoke-1").length}`
        : "задача не завершилась за 20 с",
    );

    // --- 3. Ретраи ----------------------------------------------------------
    await queue.add(
      "retry",
      { n: 2 },
      { jobId: "smoke-retry", attempts: 3, backoff: { type: "exponential", delay: 1_000 } },
    );
    const retried = await waitFor(async () => {
      const job = await queue.getJob("smoke-retry");
      if (!job) return null;
      return (await job.getState()) === "completed" ? job : null;
    }, 30_000);
    const retryFailures = failures.filter((item) => item.id === "smoke-retry");
    const retryAttempts = processedTimes("smoke-retry").length;
    const gaps = retryFailures.slice(1).map((item, index) => item.at - retryFailures[index].at);
    record(
      3,
      "Ретраи: 3 попытки, exponential backoff 1000 мс",
      Boolean(retried) && retryAttempts === 3 && retryFailures.length === 2 && gaps.every((gap) => gap >= 900 && gap < 3_500),
      retried
        ? `state=completed, попыток=${retryAttempts}, падений=${retryFailures.length}, паузы=${gaps.join("/") || "—"} мс, attemptsMade=${retried.attemptsMade}`
        : `задача не завершилась: падений=${retryFailures.length}, попыток=${retryAttempts}`,
    );

    // --- 4. Дубль jobId -----------------------------------------------------
    await queue.add("dup", { n: 3 }, { jobId: "smoke-dup" });
    const firstDup = await waitFor(async () => {
      const job = await queue.getJob("smoke-dup");
      if (!job) return null;
      return (await job.getState()) === "completed" ? job : null;
    }, 20_000);
    const dupAgain = await queue.add("dup", { n: 3 }, { jobId: "smoke-dup" });
    await sleep(1_500);
    const dupJob = await queue.getJob("smoke-dup");
    const dupProcessed = processedTimes("smoke-dup").length;
    const dupCompleted = (await queue.getJobs(["completed"])).filter((job) => job.id === "smoke-dup").length;
    record(
      4,
      "Повторный add с тем же jobId не создаёт дубль",
      Boolean(firstDup) &&
        dupProcessed === 1 &&
        dupCompleted === 1 &&
        dupJob?.timestamp === firstDup?.timestamp &&
        dupAgain.id === "smoke-dup",
      `обработок smoke-dup=${dupProcessed}, завершённых задач с этим id=${dupCompleted}, timestamp в Redis до=${firstDup?.timestamp ?? "?"} / после=${dupJob?.timestamp ?? "нет"}, повторный add вернул id=${dupAgain.id}`,
    );

    // --- 5. enableOfflineQueue:false при остановленном Redis ----------------
    redisService("stop");
    await sleep(1_000);
    const offlineQueue = new Queue(QUEUE_NAME, {
      prefix: PREFIX,
      connection: {
        host: HOST,
        port: PORT,
        ...AUTH,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        retryStrategy: () => null,
        connectTimeout: 1_000,
      },
    });
    offlineQueue.on("error", () => {});

    let addError = "";
    const addStarted = Date.now();
    try {
      await offlineQueue.add("offline", { n: 4 }, { jobId: "smoke-offline" });
    } catch (error) {
      addError = error instanceof Error ? error.message : String(error);
    }
    const addElapsed = Date.now() - addStarted;
    await offlineQueue.close();

    const redisStarted = redisService("start");
    await waitFor(async () => (await ctl.ping()) === "PONG", 30_000, 300);
    await sleep(2_000);
    const offlineJob = await queue.getJob("smoke-offline");
    record(
      5,
      "enableOfflineQueue:false отклоняет add < 2 с, задача не появляется после старта",
      Boolean(addError) && addElapsed < 2_000 && !offlineJob && processedTimes("smoke-offline").length === 0,
      `add отклонён за ${addElapsed} мс (${addError || "без ошибки"}), старт Redis ${redisStarted} мс, задача в очереди=${offlineJob ? "есть" : "нет"}`,
    );

    // --- 6. Отложенная задача переживает рестарт Redis ----------------------
    await queue.add("delayed", { n: 5 }, { jobId: "smoke-delayed", delay: 5_000 });
    const delayedBefore = processedTimes("smoke-delayed").length;
    const restartMs = redisService("restart");
    const delayed = await waitFor(async () => {
      const job = await queue.getJob("smoke-delayed");
      if (!job) return null;
      return (await job.getState()) === "completed" ? job : null;
    }, 40_000, 300);
    record(
      6,
      "Задача с delay 5 с пережила рестарт Redis",
      Boolean(delayed) && delayedBefore === 0,
      delayed
        ? `state=completed, до рестарта обработок=${delayedBefore}, рестарт занял ${restartMs} мс`
        : "задача не выполнена после рестарта",
    );

    // --- 7. Worker переживает рестарт ---------------------------------------
    const workerAfterRestart = worker.isRunning();
    await queue.add("after-restart", { n: 6 }, { jobId: "smoke-after-restart" });
    const afterRestart = await waitFor(async () => {
      const job = await queue.getJob("smoke-after-restart");
      if (!job) return null;
      return (await job.getState()) === "completed" ? job : null;
    }, 30_000);
    record(
      7,
      "Worker с maxRetriesPerRequest:null переживает рестарт",
      Boolean(afterRestart) && workerAfterRestart && processedTimes("smoke-after-restart").length === 1,
      `тот же экземпляр Worker (isRunning=${workerAfterRestart}), ошибок соединения=${workerErrors.length}, задача after-restart=${afterRestart ? "выполнена" : "не выполнена"}`,
    );

    // --- Очистка ------------------------------------------------------------
    await worker.close();
    await queue.obliterate({ force: true }).catch(() => {});
    await queue.close();
    await sleep(300);
    const leftovers = await ctl.keys(`${PREFIX}*`);
    if (leftovers.length > 0) await ctl.del(...leftovers);
    const afterCleanup = await ctl.keys(`${PREFIX}*`);
    console.log(`\nОчистка: ключей ${PREFIX}* осталось ${afterCleanup.length}`);

    // --- Итоговая таблица ---------------------------------------------------
    console.log("\n| № | Проверка | Результат | Детали |");
    console.log("|---|---|---|---|");
    for (const row of rows) {
      console.log(`| ${row.n} | ${row.name} | ${row.ok ? "OK" : "FAIL"} | ${row.detail} |`);
    }

    const failed = rows.filter((row) => !row.ok).length;
    console.log(`\nИтого: ${rows.length - failed}/${rows.length} проверок пройдено`);
    process.exitCode = failed === 0 ? 0 : 1;
  } finally {
    await worker.close().catch(() => {});
    await queue.close().catch(() => {});
    ctl.disconnect();
    stopKeepalive();
  }
}

main().catch((error) => {
  console.error("Смоук-тест упал:", error);
  process.exitCode = 1;
});
