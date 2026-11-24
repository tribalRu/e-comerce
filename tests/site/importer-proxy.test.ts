import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createAdminSessionToken } from "@/lib/admin-auth";
import { GET as importsList, POST as importsPost } from "@/app/api/importer/imports/route";
import { GET as importDetail } from "@/app/api/importer/imports/[id]/route";
import { FakeImporter } from "./helpers/fake-importer";

const ADMIN_COOKIE = `km_admin=${createAdminSessionToken()}`;
const ORIGIN_HEADERS = { origin: "http://localhost:3000", host: "localhost:3000" };
const originalImporterUrl = process.env.IMPORTER_URL;

async function startFake(): Promise<FakeImporter> {
  const fake = await FakeImporter.start();
  process.env.IMPORTER_URL = fake.url;
  return fake;
}

describe("прокси /api/importer/*", () => {
  let fake: FakeImporter;

  afterEach(async () => {
    process.env.IMPORTER_URL = originalImporterUrl;
    if (fake) await fake.stopAndRestart();
  });

  it("создание FakeImporter", async () => {
    fake = await startFake();
    expect(fake.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  describe("GET /api/importer/imports", () => {
    it("без админской cookie → 401", async () => {
      fake = await startFake();
      const response = await importsList(new NextRequest("http://localhost:3000/api/importer/imports"));
      expect(response.status).toBe(401);
    });

    it("с админской cookie → 200, тело от фейкового importer проксируется", async () => {
      fake = await startFake();
      const response = await importsList(
        new NextRequest("http://localhost:3000/api/importer/imports?limit=3", {
          headers: { cookie: ADMIN_COOKIE },
        }),
      );
      expect(response.status).toBe(200);
      const body: any = await response.json();
      expect(Array.isArray(body.imports)).toBe(true);
      expect(body.imports[0].id).toBe(1);
    });
  });

  describe("POST /api/importer/imports", () => {
    it("без Origin → 403 (CSRF)", async () => {
      fake = await startFake();
      const response = await importsPost(
        new NextRequest("http://localhost:3000/api/importer/imports", {
          method: "POST",
          headers: { cookie: ADMIN_COOKIE, "content-type": "application/json" },
          body: JSON.stringify({ urls: ["https://amazon.com/dp/B1"] }),
        }),
      );
      expect(response.status).toBe(403);
    });

    it("с Origin + cookie + тело → 200, ответ проксируется", async () => {
      fake = await startFake();
      const response = await importsPost(
        new NextRequest("http://localhost:3000/api/importer/imports", {
          method: "POST",
          headers: { ...ORIGIN_HEADERS, cookie: ADMIN_COOKIE, "content-type": "application/json" },
          body: JSON.stringify({ urls: ["https://amazon.com/dp/B1", "https://amazon.com/dp/B2"] }),
        }),
      );
      expect(response.status).toBe(200);
      const body: any = await response.json();
      expect(body.importId).toBe(1);
      expect(body.totalItems).toBe(2);
    });

    it("тело некорректный JSON → 400 (readProxyJsonBody)", async () => {
      fake = await startFake();
      const response = await importsPost(
        new NextRequest("http://localhost:3000/api/importer/imports", {
          method: "POST",
          headers: { ...ORIGIN_HEADERS, cookie: ADMIN_COOKIE, "content-type": "application/json" },
          body: "not json at all",
        }),
      );
      expect(response.status).toBe(400);
    });

    it("тело больше 16 КБ → 413", async () => {
      fake = await startFake();
      const response = await importsPost(
        new NextRequest("http://localhost:3000/api/importer/imports", {
          method: "POST",
          headers: { ...ORIGIN_HEADERS, cookie: ADMIN_COOKIE, "content-type": "application/json" },
          body: JSON.stringify({ urls: [`"${"x".repeat(20_000)}"`] }),
        }),
      );
      expect(response.status).toBe(413);
    });
  });

  describe("GET /api/importer/imports/[id] — ошибки importer пробрасываются", () => {
    it("id=1 → 200 от fake", async () => {
      fake = await startFake();
      const response = await importDetail(
        new NextRequest("http://localhost:3000/api/importer/imports/1", { headers: { cookie: ADMIN_COOKIE } }),
        { params: Promise.resolve({ id: "1" }) },
      );
      expect(response.status).toBe(200);
    });

    it("id=2 → 403 от fake (проброс)", async () => {
      fake = await startFake();
      const response = await importDetail(
        new NextRequest("http://localhost:3000/api/importer/imports/2", { headers: { cookie: ADMIN_COOKIE } }),
        { params: Promise.resolve({ id: "2" }) },
      );
      expect(response.status).toBe(403);
    });

    it("id=5 → 500 от fake пробрасывается как 502 (IMPORTER_BAD_GATEWAY)", async () => {
      fake = await startFake();
      const response = await importDetail(
        new NextRequest("http://localhost:3000/api/importer/imports/5", { headers: { cookie: ADMIN_COOKIE } }),
        { params: Promise.resolve({ id: "5" }) },
      );
      expect(response.status).toBe(502);
    });

    it("без админской cookie → 401 (до обращения к importer)", async () => {
      fake = await startFake();
      const response = await importDetail(
        new NextRequest("http://localhost:3000/api/importer/imports/1"),
        { params: Promise.resolve({ id: "1" }) },
      );
      expect(response.status).toBe(401);
    });
  });

  describe("503 при недоступном importer", () => {
    it("IMPORTER_URL — закрытый порт → 503 IMPORTER_UNAVAILABLE", async () => {
      process.env.IMPORTER_URL = "http://127.0.0.1:41998";
      const response = await importsList(
        new NextRequest("http://localhost:3000/api/importer/imports", { headers: { cookie: ADMIN_COOKIE } }),
      );
      expect(response.status).toBe(503);
    });
  });
});
