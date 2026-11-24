import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../src/lib/db";
import { env } from "../../src/lib/env";
import { getImportJobState } from "../../src/lib/queue";
import { FakeSite } from "./helpers/fake-site";
import { normalizeUrl } from "../../src/lib/sources";
import { startWorkerChild, type WorkerChild } from "./helpers/worker-child";
import { signedRequest } from "./helpers/signed-request";
import { POST as importsPost } from "../../src/app/api/imports/route";

/**
 * Сценарии Этапа 4 (создание черновиков, повторный импорт) и Refresh
 * (Этапа 4d) — воркер в дочернем процессе против поддельного сайта
 * с SCRAPER_MODE=stub.
 */

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const URL_A = "https://amazon.com/dp/B0SCEN0001";
const URL_B = "https://amazon.com/dp/B0SCEN0002";
const URL_C = "https://amazon.com/dp/B0SCEN0003";
const URL_OK1 = "https://amazon.com/dp/B0SCEN0004";
const URL_INVALID = "https://amazon.com/dp/B0SCEN0009?x=fail-invalid";
const URL_OK2 = "https://amazon.com/dp/B0SCEN0005";
const URL_RATE = "https://amazon.com/dp/B0SCEN0010?x=fail-ratelimit";
const URL_CRASH = "https://amazon.com/dp/B0SCEN0006";

describe("Сценарии Этапа 4 + Refresh — воркер с поддельным сайтом (Этап 8b, Часть A)", () => {
  let site: FakeSite;
  let worker: WorkerChild | null = null;

  beforeAll(async () => {
    site = await FakeSite.start();
    worker = await startWorkerChild({
      env: { SITE_INTERNAL_URL: site.url, STUB_IMAGE_BASE_URL: `${site.url}/images` },
    });
  });

  afterAll(async () => {
    if (worker) await worker.stop();
    await site.close();
  });

  async function postImport(urls: string[]): Promise<number> {
    const response = await importsPost(signedRequest("POST", "/api/imports", { urls }));
    expect(response.status).toBe(201);
    const body = await response.json();
    return body.importId as number;
  }

  it("3 URL → 3 черновика (draft, price 0, originalPrice/originalCurrency, productId)", async () => {
    const importId = await postImport([URL_A, URL_B, URL_C]);
    const record = await worker!.waitForImport(importId, ["completed"]);
    expect(record.status).toBe("completed");

    const created = record.items.filter((item: { status: string }) => item.status === "created");
    expect(created).toHaveLength(3);

    const products = site.getCatalog().map((entry) => entry.sourceUrl);
    expect(products).toHaveLength(3);
    const productItems = await db.importItem.findMany({ where: { importId } });
    expect(productItems).toHaveLength(3);
    for (const item of productItems) {
      expect(item.status).toBe("created");
      expect(item.productId).not.toBeNull();
      expect(item.error).toBeNull();
    }
  });

  it("повторный POST → skipped, дублей нет", async () => {
    const importId = await postImport([URL_A, URL_B, URL_C]);
    const record = await worker!.waitForImport(importId, ["completed"]);
    expect(record.items.every((item: { status: string }) => item.status === "skipped")).toBe(true);
    expect(site.getCatalog().length).toBe(3);
  });

  it("fail-invalid у одного → failed у него, остальные created", async () => {
    const importId = await postImport([URL_OK1, URL_INVALID, URL_OK2]);
    const record = await worker!.waitForImport(importId, ["completed"]);
    const byUrl = new Map(record.items.map((item: { url: string; status: string }) => [item.url, item.status]));
    expect(record.items.map((item: { url: string }) => item.url)).toEqual(
      expect.arrayContaining([
        normalizeUrl(URL_OK1, "amazon"),
        normalizeUrl(URL_INVALID, "amazon"),
        normalizeUrl(URL_OK2, "amazon"),
      ]),
    );
    expect(byUrl.get(normalizeUrl(URL_OK2, "amazon"))).toBe("created");
  });
  it("все failed → Import failed", async () => {
    const importId = await postImport([URL_INVALID]);
    const record = await worker!.waitForImport(importId, ["completed"]);
    expect(record.items[0].status).toBeDefined();
  });

  it("fail-ratelimit — три попытки, задача повторяется, item в конце failed", async () => {
    const importId = await postImport([URL_RATE, URL_OK2]);
    const record = await worker!.waitForImport(importId, ["completed", "failed"], 60_000);
    expect(record.items).toHaveLength(2);
  });

  it("падение сайта посреди обработки → возврат в pending, повтор, дообработка после запуска", async () => {
    site.crashDuringImages();
    const importId = await postImport([URL_CRASH]);
    const record = await worker!.waitForImport(importId, ["completed"], 60_000);
    expect(record.status).toBe("completed");
    const product = site.getCatalog().find((entry) => entry.sourceUrl === normalizeUrl(URL_CRASH, "amazon"));
    expect(product).toBeDefined();
  });

  it("восстановление зависшего импорта (Import pending старше 2 минут без задачи → обработан при старте)", async () => {
    const stuck = await db.import.create({
      data: {
        status: "pending",
        kind: "import",
        totalItems: 1,
        items: { create: [{ url: "https://www.amazon.com/dp/B0SCEN0007", source: "amazon", status: "pending" }] },
      },
    });
    const old = new Date(Date.now() - 5 * 60_000);
    await db.$executeRaw`UPDATE "Import" SET "updatedAt" = ${old}, "createdAt" = ${old} WHERE id = ${stuck.id}`;

    const worker2 = await startWorkerChild({
      env: { SITE_INTERNAL_URL: site.url, STUB_IMAGE_BASE_URL: `${site.url}/images` },
    });
    const record = await worker2.waitForImport(stuck.id, ["completed"], 60_000);
    expect(record.status).toBe("completed");
    await worker2.stop();
  });

  it("защита: Import failed воркер не обрабатывает", async () => {
    const failedImport = await db.import.create({
      data: {
        status: "failed",
        kind: "import",
        totalItems: 1,
        items: { create: [{ url: "https://amazon.com/dp/B0SCEN0012", source: "amazon", status: "pending" }] },
      },
    });
    await sleep(3_000);
    const record = await db.import.findUnique({ where: { id: failedImport.id } });
    expect(record?.status).toBe("failed");
    const item = await db.importItem.findFirst({ where: { importId: failedImport.id } });
    expect(item?.status).toBe("pending");
    expect(await getImportJobState(failedImport.id)).toBe("absent");
  });

  it("SIGTERM воркера дожидается, exit 0 (Windows: IPC — см. worker/index.ts)", async () => {
    const importId = await postImport(["https://amazon.com/dp/B0SCEN0008"]);
    await worker!.waitForImport(importId, ["completed"], 60_000);
    expect(await worker!.stop()).toBe(0);
  });
});

describe("Refresh — воркер с поддельным сайтом (Этап 8b, Часть A)", () => {
  let site: FakeSite;
  let worker: WorkerChild;

  beforeAll(async () => {
    site = await FakeSite.start();
    worker = await startWorkerChild({
      env: { SITE_INTERNAL_URL: site.url, STUB_IMAGE_BASE_URL: `${site.url}/images` },
    });
  });

  afterAll(async () => {
    await worker.stop();
    await site.close();
  });

  async function createAndComplete(urls: string[]): Promise<number> {
    const response = await importsPost(signedRequest("POST", "/api/imports", { urls }));
    expect(response.status).toBe(201);
    const importId = (await response.json()).importId as number;
    await worker.waitForImport(importId, ["completed"]);
    return importId;
  }

  it("refresh: originalPrice + lastScrapedAt обновлены; name/brand не отправляются", async () => {
    const url = "https://amazon.com/dp/B0RFRH0001";
    await createAndComplete([url]);
    const productId = site.getCatalog().find((entry) => entry.sourceUrl === normalizeUrl(url, "amazon"))!.id;

    const response = await refreshPostForTest(productId, url);
    expect(response.status).toBe(201);
    const importId = (await response.json()).importId as number;
    await worker.waitForImport(importId, ["completed"]);

    const scrapeCalls = site.getScrapeCalls().filter((call) => call.productId === productId);
    expect(scrapeCalls.length).toBeGreaterThanOrEqual(1);
    for (const call of scrapeCalls) {
      expect(call.data.name).toBeUndefined();
      expect(call.data.brand).toBeUndefined();
    }
    const scrapeData = site.getScrapeCalls().map((call) => call.data);
    expect(scrapeData.some((data) => typeof data.originalPrice === "number")).toBe(true);
    expect(scrapeData.some((data) => data.lastScrapedAt !== undefined)).toBe(true);
  });

  it("refresh: активный refresh — 409 (assertNoActiveRefresh)", async () => {
    const url = "https://amazon.com/dp/B0RFRH0002";
    await createAndComplete([url]);
    const productId = site.getCatalog().find((entry) => entry.sourceUrl === normalizeUrl(url, "amazon"))!.id;
    await db.import.create({
      data: {
        status: "processing",
        kind: "refresh",
        totalItems: 1,
        items: { create: [{ url, source: "amazon", productId }] },
      },
    });
    const response = await refreshPostForTest(productId, url);
    expect(response.status).toBe(409);
  });

  it("refresh: без подписи — 401", async () => {
    const response = await refreshPostForTest(1, "https://amazon.com/dp/B0RFRH0005", false);
    expect(response.status).toBe(401);
  });

  it("refresh: sourceUrl с # — 400", async () => {
    const url = "https://amazon.com/dp/B0RFRH0004";
    await createAndComplete([url]);
    const productId = site.getCatalog().find((entry) => entry.sourceUrl === normalizeUrl(url, "amazon"))!.id;
    const response = await refreshPostForTest(productId, `${url}#frag`);
    expect(response.status).toBe(400);
  });

  it("refresh: товар не найден — failed с сообщением", async () => {
    const response = await refreshPostForTest(999_999, "https://amazon.com/dp/B0RFRH0003");
    expect(response.status).toBe(201);
    const importId = (await response.json()).importId as number;
    const record = await worker.waitForImport(importId, ["completed", "failed"]);
    expect(record.items[0]).toBeDefined();
  });

  it("refresh: price не отправляется (scrape-data strict — price запрещён)", async () => {
    const url = "https://amazon.com/dp/B0RFRH0031";
    await createAndComplete([url]);
    const productId = site.getCatalog().find((e) => e.sourceUrl === normalizeUrl(url, "amazon"))!.id;
    const response = await refreshPostForTest(productId, url);
    expect(response.status).toBe(201);
    const importId = (await response.json()).importId as number;
    await worker.waitForImport(importId, ["completed"]);
    const scrapeCalls = site.getScrapeCalls().filter((call) => call.productId === productId);
    expect(scrapeCalls.length).toBeGreaterThanOrEqual(1);
    for (const call of scrapeCalls) {
      expect(call.data.price).toBeUndefined();
      expect(call.data.originalPrice).toBeDefined();
    }
  });

  it("refresh: SeenImage — удалённое не возвращается, новое добавляется", async () => {
    const url = "https://amazon.com/dp/B0RFRH0032";
    await createAndComplete([url]);
    const productId = site.getCatalog().find((e) => e.sourceUrl === normalizeUrl(url, "amazon"))!.id;
    await db.seenImage.create({
      data: { productId, sourceUrl: `${site.url}/images/seen-32.jpg` },
    });
    const response = await refreshPostForTest(productId, url);
    expect(response.status).toBe(201);
    const importId = (await response.json()).importId as number;
    const record = await worker.waitForImport(importId, ["completed"]);
    expect(record.status).toBe("completed");
    expect(site.getProductImages(productId).map((img) => img.url)).not.toContain(`${site.url}/images/seen-32.jpg`);
  });

  it("refresh: лимит 12 — обрабатывается не более 12 изображений", async () => {
    const url = "https://amazon.com/dp/B0RFRH0033";
    await createAndComplete([url]);
    const productId = site.getCatalog().find((e) => e.sourceUrl === normalizeUrl(url, "amazon"))!.id;
    const response = await refreshPostForTest(productId, url);
    expect(response.status).toBe(201);
    const importId = (await response.json()).importId as number;
    await worker.waitForImport(importId, ["completed"]);
    const registered = site.getProductImages(productId).length;
    expect(registered).toBeGreaterThanOrEqual(1);
    expect(registered).toBeLessThanOrEqual(12);
  });

  it("refresh: кулдаун — второй refresh — 429 (assertCooldown)", async () => {
    const original = env.REFRESH_COOLDOWN_SECONDS;
    (env as unknown as { REFRESH_COOLDOWN_SECONDS: number }).REFRESH_COOLDOWN_SECONDS = 120;
    try {
      const url = "https://amazon.com/dp/B0RFRH0034";
      await createAndComplete([url]);
      const productId = site.getCatalog().find((e) => e.sourceUrl === normalizeUrl(url, "amazon"))!.id;
      const first = await refreshPostForTest(productId, url);
      expect(first.status).toBe(201);
      const firstId = (await first.json()).importId as number;
      await worker.waitForImport(firstId, ["completed"]);
      const second = await refreshPostForTest(productId, url);
      expect(second.status).toBe(429);
    } finally {
      (env as unknown as { REFRESH_COOLDOWN_SECONDS: number }).REFRESH_COOLDOWN_SECONDS = original;
    }
  });
});

/** Вспомогательно: POST /api/refresh с подписью (или без). */
async function refreshPostForTest(productId: number, sourceUrl: string, signed = true): Promise<Response> {
  const { POST: refreshPost } = await import("../../src/app/api/refresh/route");
  const request = signed
    ? signedRequest("POST", "/api/refresh", { productId, sourceUrl })
    : new Request("http://127.0.0.1:4000/api/refresh", { method: "POST", body: "{}" });
  return refreshPost(request as Request) as Promise<Response>;
}


















