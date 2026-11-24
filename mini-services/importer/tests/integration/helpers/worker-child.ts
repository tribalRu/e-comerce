import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { db } from "../../../src/lib/db";

/**
 * Дочерний процесс воркера (Этап 8b, Часть A) — запускается через Bun
 * (Vitest выполняется под Node — не может запускать TS напрямую).
 * Изолированная БД/очередь через env (setup.ts). Ожидания — опрос с
 * коротким интервалом и дедлайном.
 */

function isExecutableFile(candidate: string): boolean {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function findBun(): string {
  // Путь напрямую — execPath при `bun run` в среде как E:/.../npm/node_modules/bun/bin/bun.exe.
  const explicit = [
    path.resolve(os.homedir(), "AppData/Roaming/npm/node_modules/bun/bin/bun.exe"),
    path.resolve(os.homedir(), "AppData/Roaming/npm/node_modules/bun/bin/bun"),
    path.resolve(os.homedir(), ".bun/bin/bun.exe"),
    path.resolve(os.homedir(), ".bun/bin/bun"),
  ];
  for (const candidate of explicit) {
    if (isExecutableFile(candidate)) return candidate;
  }
  for (const dir of (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
    for (const name of ["bun", "bun.exe"]) {
      const candidate = path.join(dir, name);
      if (isExecutableFile(candidate)) return candidate;
    }
  }
  return "bun";
}

function workerSpawn(): { command: string; args: string[] } {
  return { command: findBun(), args: ["src/worker/index.ts"] };
}

export interface WorkerChild {
  /** Детский процесс воркера. */
  child: ChildProcess;
  /** Весь вывод воркера (stdout+stderr) до момента вызова. */
  stdout(): string;
  /** Ждёт пока Import попадёт в статус; возвращает запись импорта. Падает при выходе воркера или дедлайне. */
  waitForImport(importId: number, statuses: string[], timeoutMs?: number): Promise<any>;
  /** Ждёт, пока воркер выйдет. Windows: SIGTERM недоставим — используется IPC
   *  (комментарий в src/worker/index.ts); возвращает код выхода. */
  stop(): Promise<number>;
  /** IPC-сообщение: вызывает тот же shutdown воркера (см. worker.sendShutdownViaIpc). */
  sendShutdownViaIpc(): void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startWorkerChild(options: { env?: Record<string, string> } = {}): Promise<WorkerChild> {
  const { command, args } = workerSpawn();
  const child = spawn(command, [...args], {
    cwd: process.cwd(),
    env: { ...process.env, ...options.env },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });

  let output = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });

  const handle: WorkerChild = {
    child,
    stdout: () => output,
    async waitForImport(importId: number, statuses: string[], timeoutMs = 45_000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (child.exitCode !== null) {
          throw new Error(`Воркер вышел раньше завершения импорта #${importId} (code=${child.exitCode}); вывод: ${output.slice(-2000)}`);
        }
        const record = await db.import.findUnique({
          where: { id: importId },
          include: { items: { orderBy: { id: "asc" } } },
        });
        if (record && statuses.includes(record.status)) return record;
        await sleep(100);
      }
      const record = await db.import.findUnique({
        where: { id: importId },
        include: { items: { orderBy: { id: "asc" } } },
      });
      throw new Error(
        `Таймаут ожидания импорта #${importId}: текущий статус=${record?.status}; вывод: ${output.slice(-2000)}`,
      );
    },
    async stop(): Promise<number> {
      if (child.exitCode !== null) return child.exitCode;
      handle.sendShutdownViaIpc();
      const code = await new Promise<number>((resolve) => {
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          resolve(-9);
        }, 10_000);
        child.once("exit", (exitCode) => {
          clearTimeout(timer);
          resolve(exitCode ?? 0);
        });
      });
      return code;
    },
    sendShutdownViaIpc(): void {
      // Windows — POSIX-сигналы недоставимы: IPC триггерит тот же shutdown воркера.
      child.send?.({ type: "shutdown" });
    },
  };
  return handle;
}
