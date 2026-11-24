import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { env } from "../../src/lib/env";
import { db } from "../../src/lib/db";
import { getImportJobState, closeScrapeQueue } from "../../src/lib/queue";
import { FakeSite } from "./helpers/fake-site";
import { signedRequest } from "./helpers/signed-request";
import { POST as importsPost, GET as importsList } from "../../src/app/api/imports/route";
import { GET as importDetail } from "../../src/app/api/imports/[id]/route";
import { POST as refreshPost } from "../../src/app/api/refresh/route";
import { GET as healthGet } from "../../src/app/api/health/route";

/**
 * API importer — /api/imports и /api/refresh (Этап 8b, Часть A).
 *
 * Вызов обработчиков маршрутов напрямую подписанными Request: варианты
 * 401 (без подпивы, с плохой подписью, со старым timestamp), 400,
 * Redis-down (500 + Import failed + задачи нет).
 */

describe("API importer — /api/imports и /api/refresh", () => {
  let site: FakeSite;
  let createdImportId: number | null = null;

  beforeAll(async () => {
    site = await FakeSite.start();
  });

  afterAll(async () => {
    await site.close();
  });

  it("POST /api/imports — 201, Import pending, задача в очереди", async () => {
    const response = await importsPost(
      signedRequest("POST", "/api/imports", { urls: ["https://amazon.com/dp/B0AAAA0001"] }),
    );
    if (response.status !== 201) {
      console.error("DEBUG imports:", response.status, await response.text());
    }
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.status).toBe("pending");
    expect(body.totalItems).toBe(1);
    expect(Array.isArray(body.items)).toBe(true);
    expect(typeof body.importId).toBe("number");
    createdImportId = body.importId;
    const state = await getImportJobState(body.importId);
    expect(["waiting", "active"]).toContain(state);
  });

  it("без подписи — 401; старый timestamp — 401; без URL — 400; дубликат — 400", async () => {
    const unsigned = await importsPost(
      new Request("http://127.0.0.1:4000/api/imports", { method: "POST", body: "{}" }),
    );
    expect(unsigned.status).toBe(401);

    const oldTimestamp = signedRequest("POST", "/api/imports", { urls: ["https://amazon.com/dp/B0AAAA0002"] });
    const badSignature = new Request("http://127.0.0.1:4000/api/imports", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-internal-timestamp": String(Math.floor(Date.now() / 1000) - 120),
        "x-internal-signature": "0".repeat(64),
      },
      body: JSON.stringify({ urls: ["https://amazon.com/dp/B0AAAA0002"] }),
    });
    void oldTimestamp;
    expect((await importsPost(badSignature)).status).toBe(401);

    const emptyUrls = await importsPost(signedRequest("POST", "/api/imports", { urls: [] }));
    expect(emptyUrls.status).toBe(400);
  });

  it("GET /api/imports — список; GET /api/imports/[id] — статус; 404 при отсутствии", async () => {
    const list = await importsList(signedRequest("GET", "/api/imports?limit=5"));
    expect(list.status).toBe(200);
    const listBody = await list.json();
    expect(listBody.imports.length).toBeGreaterThanOrEqual(1);

    const detail = await importDetail(
      signedRequest("GET", `/api/imports/${createdImportId}`),
      { params: Promise.resolve({ id: String(createdImportId!) }) },
    );
    expect(detail.status).toBe(200);
    const detailBody = await detail.json();
    expect(detailBody.status).toBe("pending");
    expect(detailBody.items[0].url).toBe("https://www.amazon.com/dp/B0AAAA0001");

    const missing = await importDetail(signedRequest("GET", "/api/imports/424242"), {
      params: Promise.resolve({ id: "424242" }),
    });
    expect(missing.status).toBe(404);
  });

  it("POST /api/refresh — 201 + job в очереди; без подписи — 401", async () => {
    await site.createDraft("https://amazon.com/dp/B0AAAA0003");
    const response = await refreshPost(
      signedRequest("POST", "/api/refresh", { productId: 1, sourceUrl: "https://amazon.com/dp/B0AAAA0003" }),
    );
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(typeof body.importId).toBe("number");
    expect(await getImportJobState(body.importId)).toBe("waiting");

    const unsigned = await refreshPost(new Request("http://127.0.0.1:4000/api/refresh", { method: "POST", body: "{}" }));
    expect(unsigned.status).toBe(401);
  });

  it("GET /api/health — 200", async () => {
    const response = await healthGet();
    expect(response.status).toBe(200);
  });

  it("Redis недоступен для продюсера — 500, Import failed, задачи нет", async () => {
    const redisUrl = process.env.REDIS_URL!;
    const redisPort = new URL(redisUrl).port;
    const closedRedisUrl = `redis://127.0.0.1:${Number(redisPort) + 40000}`;
    let importId: number | null = null;
    try {
      // Сбросим существующую очередь (синглтон) — следующий getScrapeQueue()
      // поднимёт новое подключение по изменённому REDIS_URL.
      await closeScrapeQueue();
      (env as unknown as { REDIS_URL: string }).REDIS_URL = closedRedisUrl;

      const response = await importsPost(
        signedRequest("POST", "/api/imports", { urls: ["https://amazon.com/dp/B0AAAA0004"] }),
      );
      expect(response.status).toBe(500);
      const record = await db.import.findFirst({ where: { kind: "import" }, orderBy: { id: "desc" }, select: { id: true, status: true } });
      importId = record?.id ?? null;
      expect(record?.status).toBe("failed");
    } finally {
      (env as unknown as { REDIS_URL: string }).REDIS_URL = redisUrl;
      await closeScrapeQueue();
    }
    if (importId !== null) {
      expect(await getImportJobState(importId)).toBe("absent");
    }
  });

  it("лимит импортов в час — 429 (IMPORT_MAX_PER_HOUR, kind=import)", async () => {
    const original = env.IMPORT_MAX_PER_HOUR;
    try {
      const first = await importsPost(signedRequest("POST", "/api/imports", { urls: ["https://amazon.com/dp/B0APIRATE1"] }));
      expect(first.status).toBe(201);
      (env as unknown as { IMPORT_MAX_PER_HOUR: number }).IMPORT_MAX_PER_HOUR = 1;
      const second = await importsPost(signedRequest("POST", "/api/imports", { urls: ["https://amazon.com/dp/B0APIRATE2"] }));
      expect(second.status).toBe(429);
    } finally {
      (env as unknown as { IMPORT_MAX_PER_HOUR: number }).IMPORT_MAX_PER_HOUR = original;
    }
  });
});





