import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash, createHmac } from "node:crypto";
import {
  createDraft,
  getSpecOptions,
  lookup,
  registerImages,
  SiteApiError,
} from "../../src/lib/siteApi";
import { env } from "../../src/lib/env";
import { MockServer } from "../helpers/mock-server";

describe("siteApi", () => {
  let originalSiteUrl: string;
  let currentServerUrl = "";

  beforeEach(() => {
    originalSiteUrl = env.SITE_INTERNAL_URL;
  });

  afterEach(() => {
    if (currentServerUrl) env.SITE_INTERNAL_URL = currentServerUrl;
    currentServerUrl = "";
    env.SITE_INTERNAL_URL = originalSiteUrl;
  });

  async function startServer(options: { verify?: boolean } = {}): Promise<ReturnType<typeof MockServer.start>> {
    const server = await MockServer.start(options);
    env.SITE_INTERNAL_URL = server.url;
    return server;
  }

  it("lookup возвращает found (сервер верифицирует подпись)", async () => {
    const server = await startServer({ verify: true });
    server.respond("/api/internal/catalog/lookup", {
      status: 200,
      body: JSON.stringify({ found: { "https://amazon.com/dp/B0ABC12345": 12 } }),
      headers: { "content-type": "application/json" },
    });

    const found = await lookup(["https://amazon.com/dp/B0ABC12345"]);
    expect(found).toEqual({ "https://amazon.com/dp/B0ABC12345": 12 });
    expect(server.requests).toHaveLength(1);

    const request = server.requests[0];
    expect(request.headers["x-internal-timestamp"]).toBeTruthy();
    expect(request.headers["x-internal-signature"]).toMatch(/^[a-f0-9]{64}$/);
    await server.close();
  });

  it("подпись соответствует документированной формуле (pathname + search)", async () => {
    const server = await startServer({ verify: true });
    server.respond("/api/internal/catalog/lookup", {
      status: 200,
      body: JSON.stringify({ found: {} }),
      headers: { "content-type": "application/json" },
    });

    const urls = ["https://amazon.com/dp/B0ABC12345"];
    await lookup(urls);

    const request = server.requests[0];
    const timestamp = request.headers["x-internal-timestamp"];
    const body = JSON.stringify({ urls });
    const bodyHash = createHash("sha256").update(body).digest("hex");
    const payload = `${timestamp}.POST./api/internal/catalog/lookup.${bodyHash}`;
    const expected = createHmac("sha256", env.INTERNAL_API_SECRET).update(payload).digest("hex");

    expect(request.headers["x-internal-signature"]).toBe(expected);
    await server.close();
  });

  it("ретраи на 5xx (до 3 попыток), 4xx без повторов", async () => {
    const server = await startServer({ verify: true });
    server.respond("/api/internal/catalog/lookup", {
      status: 500,
      body: JSON.stringify({ error: { code: "BOOM", message: "server error" } }),
      headers: { "content-type": "application/json" },
    });

    await expect(lookup(["https://amazon.com/dp/B0ABC12345"])).rejects.toBeInstanceOf(SiteApiError);
    expect(server.requests).toHaveLength(3);
    await server.close();

    const server2 = await startServer({ verify: true });
    server2.respond("/api/internal/catalog/lookup", {
      status: 404,
      body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Нет" } }),
      headers: { "content-type": "application/json" },
    });
    await expect(lookup(["https://amazon.com/dp/B0ABC12345"])).rejects.toBeInstanceOf(SiteApiError);
    expect(server2.requests).toHaveLength(1);
    await server2.close();
  });

  it("сетевая ошибка (порт закрыт) → SiteApiError с кодом NETWORK_ERROR после повторов", async () => {
    const server = await MockServer.start();
    const port = new URL(server.url).port;
    await server.close();

    const previous = env.SITE_INTERNAL_URL;
    env.SITE_INTERNAL_URL = `http://127.0.0.1:${port}`;

    const error = await lookup([]).catch((caught) => caught);
    expect(error).toBeInstanceOf(SiteApiError);
    expect((error as SiteApiError).code).toBe("NETWORK_ERROR");
    expect((error as SiteApiError).retryable).toBe(true);
    env.SITE_INTERNAL_URL = previous;
  });

  it("пути запросов: /api/internal/catalog/lookup и createDraft и registerImages", async () => {
    const server = await startServer({ verify: true });
    server.respond("/api/internal/catalog/lookup", {
      status: 200,
      body: JSON.stringify({ found: { "https://a": 3 } }),
      headers: { "content-type": "application/json" },
    });
    server.respond("/api/internal/catalog/drafts", {
      status: 201,
      body: JSON.stringify({ productId: 42, existed: false }),
      headers: { "content-type": "application/json" },
    });
    server.respond("/api/internal/catalog/products/42/images", {
      status: 200,
      body: JSON.stringify({ productId: 42, created: 2, image: "/images/uploads/x.webp" }),
      headers: { "content-type": "application/json" },
    });

    expect(await lookup(["https://a"])).toEqual({ "https://a": 3 });
    expect(await createDraft({ sourceUrl: "https://a", sourceSite: "amazon", name: "x" })).toEqual({
      productId: 42,
      existed: false,
    });
    expect(
      await registerImages(42, [{ url: "/images/uploads/x.webp", sha256: "abc", sortOrder: 0, isMain: true }]),
    ).toEqual({ productId: 42, created: 2, image: "/images/uploads/x.webp" });

    const paths = server.requests.map((entry) => new URL(`http://x${entry.path}`).pathname);
    expect(paths).toEqual([
      "/api/internal/catalog/lookup",
      "/api/internal/catalog/drafts",
      "/api/internal/catalog/products/42/images",
    ]);
    await server.close();
  });

  it("readSuccess с битым JSON → SiteApiError INVALID_RESPONSE", async () => {
    const server = await startServer({ verify: true });
    server.respond("/api/internal/catalog/lookup", {
      status: 200,
      body: "{not json",
      headers: { "content-type": "application/json" },
    });
    const error = await lookup(["https://a"]).catch((caught) => caught);
    expect(error).toBeInstanceOf(SiteApiError);
    expect((error as SiteApiError).code).toBe("INVALID_RESPONSE");
    await server.close();
  });

  it("ошибка сервера без JSON-тела → HTTP_<code>", async () => {
    const server = await startServer({ verify: true });
    server.respond("/api/internal/catalog/lookup", { status: 502, body: "", headers: { "content-type": "text/plain" } });
    const error = await lookup(["https://a"]).catch((caught) => caught);
    expect(error).toBeInstanceOf(SiteApiError);
    expect((error as SiteApiError).code).toBe("HTTP_502");
    expect((error as SiteApiError).status).toBe(502);
    expect((error as SiteApiError).retryable).toBe(true);
    await server.close();
  });

  it("GET без тела подписывается пустым телом и проходит проверку подписи", async () => {
    const server = await startServer({ verify: true });
    server.respond("/api/internal/catalog/spec-options", {
      status: 200,
      body: JSON.stringify({
        items: [
          {
            id: 1,
            field: "dollType",
            value: "Кукла",
            parentField: "",
            parentValue: "",
            sort: 0,
          },
        ],
      }),
      headers: { "content-type": "application/json" },
    });

    const items = await getSpecOptions();

    expect(items).toHaveLength(1);
    expect(items[0]?.value).toBe("Кукла");
    expect(server.requests[0]?.method).toBe("GET");
    await server.close();
  });

  it("битый справочник → SiteApiError INVALID_RESPONSE", async () => {
    const server = await startServer({ verify: true });
    server.respond("/api/internal/catalog/spec-options", {
      status: 200,
      body: JSON.stringify({
        items: [
          {
            id: 1,
            field: "dollType",
            value: null,
            parentField: "",
            parentValue: "",
            sort: 0,
          },
        ],
      }),
      headers: { "content-type": "application/json" },
    });

    const error = await getSpecOptions().catch((caught) => caught);

    expect(error).toBeInstanceOf(SiteApiError);
    expect((error as SiteApiError).code).toBe("INVALID_RESPONSE");
    await server.close();
  });
});
