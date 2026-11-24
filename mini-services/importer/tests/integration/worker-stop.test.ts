import { describe, expect, it } from "vitest";
import { db } from "../../src/lib/db";
import { startWorkerChild, type WorkerChild } from "./helpers/worker-child";
import { signedRequest } from "./helpers/signed-request";
import { POST as importsPost } from "../../src/app/api/imports/route";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await sleep(100);
  }
  throw new Error("waitFor: условие не выполнилось за таймаут");
}

describe("worker-stop — измерения остановки (Этап 8b)", () => {
  it("a) воркер без задач: IPC остановка, код 0, < 3 с, логи без принудительного выхода", async () => {
    const worker = await startWorkerChild();
    await waitFor(() => worker.stdout().includes("Воркер импорта готов к работе"), 30_000);
    const t0 = performance.now();
    worker.sendShutdownViaIpc();
    const code = await worker.stop();
    const ms = performance.now() - t0;
    console.error("[stop-ms]", ms.toFixed(0));
    expect(code).toBe(0);
    expect(ms).toBeLessThan(3000);
    const out = worker.stdout();
    expect(out).toContain("Останавливаем воркер");
    expect(out).toContain("Воркер импорта остановлен");
    expect(out).not.toContain("принудительный выход");
  });

  it("б) задача с маркером slow: остановка во время processing, код 0, без принудительного выхода", async () => {
    const worker = await startWorkerChild();
    const response = await importsPost(signedRequest("POST", "/api/imports", { urls: ["https://amazon.com/dp/B0SLOW0000"] }));
    expect(response.status).toBe(201);
    const importId = (await response.json()).importId as number;
    await waitFor(async () => {
      const record = await db.import.findUnique({ where: { id: importId } });
      return record?.status === "processing";
    }, 30_000);
    const t0 = performance.now();
    worker.sendShutdownViaIpc();
    const code = await worker.stop();
    const ms = performance.now() - t0;
    console.error("[stop-ms-slow]", ms.toFixed(0));
    expect(code).toBe(0);
    expect(worker.stdout()).not.toContain("принудительный выход");
  });
});
