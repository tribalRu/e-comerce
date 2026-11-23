import { describe, expect, it } from "vitest";
import { FirecrawlClient } from "../../../src/lib/scrapers/firecrawl";
import { ProviderNotConfiguredError } from "../../../src/lib/scrapers/base";
import { MockServer } from "../../helpers/mock-server";
import { generateImages } from "../../helpers/image-gen";

describe("FirecrawlClient", () => {
  it("scrape возвращает rawHtml и метаданные", async () => {
    const { jpeg } = await generateImages();
    const server = await MockServer.start();
    server.respond("/v2/scrape", {
      status: 200,
      body: JSON.stringify({ success: true, data: { rawHtml: "<html>hi</html>", metadata: { statusCode: 200, title: "x" } } }),
      headers: { "content-type": "application/json" },
    });

    const client = new FirecrawlClient({
      apiKey: "fc-test-token",
      baseUrl: server.url,
      timeoutMs: 5_000,
    });
    const result = await client.scrape("https://shop.mattel.com/products/x");
    expect(result.rawHtml).toBe("<html>hi</html>");
    expect(result.metadata.statusCode).toBe(200);
    expect(result.endpoint).toBe(`${server.url}/v2/scrape`);

    const request = server.requests[0];
    expect(request.method).toBe("POST");
    expect(request.headers["authorization"]).toBe("Bearer fc-test-token");
    expect(String(request.headers["content-type"] ?? "")).toContain("application/json");
    void jpeg;
    await server.close();
  });

  it("success:false → InvalidScrapedDataError", async () => {
    const server = await MockServer.start();
    server.respond("/v2/scrape", {
      status: 200,
      body: JSON.stringify({ success: false, error: "nope" }),
      headers: { "content-type": "application/json" },
    });
    const client = new FirecrawlClient({ apiKey: "fc", baseUrl: server.url });
    await expect(client.scrape("https://shop.mattel.com/products/x")).rejects.toThrow(/Firecrawl|ошиб/i);
    await server.close();
  });

  it("без API-ключа → ProviderNotConfiguredError", async () => {
    const client = new FirecrawlClient({ apiKey: "" });
    await expect(client.scrape("https://shop.mattel.com/products/x")).rejects.toBeInstanceOf(
      ProviderNotConfiguredError,
    );
  });

  it("некорректный ответ (не JSON) → InvalidScrapedDataError", async () => {
    const server = await MockServer.start();
    server.respond("/v2/scrape", { status: 200, body: "not-json", headers: { "content-type": "text/plain" } });
    const client = new FirecrawlClient({ apiKey: "fc", baseUrl: server.url });
    await expect(client.scrape("https://shop.mattel.com/products/x")).rejects.toThrow(/JSON/i);
    await server.close();
  });
});
