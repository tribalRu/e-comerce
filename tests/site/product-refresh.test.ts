import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST as refreshProduct } from "@/app/api/products/[id]/refresh/route";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { createDraftProduct } from "./helpers/db-helpers";
import { FakeImporter } from "./helpers/fake-importer";

/**
 * Обновление импортированного товара: POST /api/products/[id]/refresh.
 *
 * Эндпоинт связывает каталог сайта и importer'а: он проверяет, что товар
 * создан импортом (есть sourceUrl без «#»), и ставит refresh в очередь.
 */

const ORIGIN = "http://localhost:3000";
const ORIGIN_HEADERS = { origin: ORIGIN, host: "localhost:3000" };
const ADMIN_COOKIE_HEADER = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;
const originalImporterUrl = process.env.IMPORTER_URL;

let fake: FakeImporter | null = null;

afterEach(async () => {
  process.env.IMPORTER_URL = originalImporterUrl;
  if (fake) {
    await fake.stopAndRestart();
    fake = null;
  }
});

async function startFake(): Promise<FakeImporter> {
  fake = await FakeImporter.start();
  process.env.IMPORTER_URL = fake.url;
  return fake;
}

function refreshRequest(id: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`${ORIGIN}/api/products/${id}/refresh`, {
    method: "POST",
    headers: { cookie: ADMIN_COOKIE_HEADER, ...ORIGIN_HEADERS, ...headers },
  });
}

describe("POST /api/products/[id]/refresh", () => {
  it("без админской cookie → 401", async () => {
    await startFake();
    const response = await refreshProduct(
      new NextRequest(`${ORIGIN}/api/products/1/refresh`, {
        method: "POST",
        headers: ORIGIN_HEADERS,
      }),
      { params: Promise.resolve({ id: "1" }) },
    );

    expect(response.status).toBe(401);
  });

  it("с неверным Origin → 403 (CSRF)", async () => {
    await startFake();
    const response = await refreshProduct(
      refreshRequest("1", { origin: "http://evil.example" }),
      { params: Promise.resolve({ id: "1" }) },
    );

    expect(response.status).toBe(403);
  });

  it("с нечисловым id → 404 NOT_FOUND", async () => {
    await startFake();
    const response = await refreshProduct(refreshRequest("abc"), {
      params: Promise.resolve({ id: "abc" }),
    });

    expect(response.status).toBe(404);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: { code: "NOT_FOUND" } });
  });

  it("с несуществующим товаром → 404 NOT_FOUND", async () => {
    await startFake();
    const response = await refreshProduct(refreshRequest("999999"), {
      params: Promise.resolve({ id: "999999" }),
    });

    expect(response.status).toBe(404);
  });

  it("для товара без sourceUrl → 400 NOT_IMPORTED", async () => {
    await startFake();
    const id = await createDraftProduct({ sourceUrl: null });

    const response = await refreshProduct(refreshRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(400);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: { code: "NOT_IMPORTED" } });
  });

  it("для sourceUrl с фрагментом # → 400 INVALID_SOURCE_URL", async () => {
    await startFake();
    const id = await createDraftProduct({ sourceUrl: "https://www.amazon.com/dp/B1#ref" });

    const response = await refreshProduct(refreshRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(400);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: { code: "INVALID_SOURCE_URL" } });
  });

  it("ставит refresh в очередь importer'а → 201 и importId", async () => {
    const importer = await startFake();
    const sourceUrl = "https://www.amazon.com/dp/B000TEST01";
    const id = await createDraftProduct({ sourceUrl });

    const response = await refreshProduct(refreshRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(201);
    const body: unknown = await response.json();
    expect(body).toEqual({ importId: 7 });

    const call = importer
      .getCalls()
      .find((item) => item.path === "/api/refresh" && item.method === "POST");
    expect(call).toBeDefined();
    expect(JSON.parse(call?.body ?? "{}")).toEqual({ productId: id, sourceUrl });
  });

  it("если importer недоступен → 503 IMPORTER_UNAVAILABLE", async () => {
    const id = await createDraftProduct({ sourceUrl: "https://www.amazon.com/dp/B2" });
    process.env.IMPORTER_URL = "http://127.0.0.1:41998";

    const response = await refreshProduct(refreshRequest(String(id)), {
      params: Promise.resolve({ id: String(id) }),
    });

    expect(response.status).toBe(503);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ error: { code: "IMPORTER_UNAVAILABLE" } });
  });
});
