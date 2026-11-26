import { describe, expect, it, vi } from "vitest";
import {
  TargetScraperAdapter,
  parseTargetPage,
} from "../../../src/lib/scrapers/target";
import { CrawlbaseClient } from "../../../src/lib/scrapers/crawlbase";
import { InvalidScrapedDataError } from "../../../src/lib/scrapers/base";
import { MockServer } from "../../helpers/mock-server";

/**
 * Адаптер Target: Crawlbase отдаёт HTML (встроенного экстрактора для Target
 * у провайдера нет), разбор — общий модуль HTML-продукта.
 *
 * Живые вызовы провайдера не выполняются — локальный mock-сервер.
 */

vi.mock("../../../src/lib/scrapers/raw-response", () => ({
  saveRawResponse: vi.fn(async () => null),
}));

const URL_PRODUCT = "https://www.target.com/p/-/A-81234567";

const TARGET_HTML = `<!doctype html>
<html>
  <head>
    <meta property="og:title" content="Target — Doll House Playset">
    <meta property="og:image" content="https://scene7.target.com/is/image/TargetInc/og.jpg">
  </head>
  <body>
    <h1 data-test="product-title">Doll House Playset</h1>
    <a data-test="product-brand" href="/brand/-/A-1">Funskool</a>
    <div data-test="product-price">$19.99</div>
    <div data-test="product-description">Includes 12 rooms and furniture.</div>
    <div data-test="product-image"><img src="//scene7.target.com/is/image/TargetInc/1.jpg" alt="Doll House"></div>
  </body>
</html>`;

describe("parseTargetPage", () => {
  it("читает title, brand, price и описание по селекторам data-test", () => {
    const item = parseTargetPage(TARGET_HTML, URL_PRODUCT);

    expect(item.name).toBe("Doll House Playset");
    expect(item.brand).toBe("Funskool");
    expect(item.originalPrice).toBe(19.99);
    expect(item.originalCurrency).toBe("USD");
    expect(item.description).toContain("Includes 12 rooms and furniture.");
    expect(item.source).toBe("target");
    expect(item.sourceUrl).toBe(URL_PRODUCT);
  });

  it("протокол-relative фото становится абсолютным https-URL", () => {
    const item = parseTargetPage(TARGET_HTML, URL_PRODUCT);

    expect(item.images.map((image) => image.url)).toContain(
      "https://scene7.target.com/is/image/TargetInc/1.jpg",
    );
  });

  it("JSON-LD имеет приоритет над селекторами data-test", () => {
    const html = `<html><body>
      <h1 data-test="product-title">DOM Name</h1>
      <script type="application/ld+json">${JSON.stringify({
        "@type": "Product",
        name: "JSON-LD Name",
        brand: { name: "JSON-LD Brand" },
        description: "JSON-LD description",
        image: "https://scene7.target.com/is/image/TargetInc/jsonld.jpg",
        offers: { price: "25.50", priceCurrency: "USD" },
      })}</script>
    </body></html>`;

    const item = parseTargetPage(html, URL_PRODUCT);

    expect(item.name).toBe("JSON-LD Name");
    expect(item.brand).toBe("JSON-LD Brand");
    expect(item.originalPrice).toBe(25.5);
    expect(item.originalCurrency).toBe("USD");
    expect(item.description).toBe("JSON-LD description");
  });

  it("пустой HTML — InvalidScrapedDataError", () => {
    expect(() => parseTargetPage("", URL_PRODUCT)).toThrow(InvalidScrapedDataError);
    expect(() => parseTargetPage("   ", URL_PRODUCT)).toThrow(InvalidScrapedDataError);
  });

  it("без названия — InvalidScrapedDataError", () => {
    expect(() =>
      parseTargetPage("<html><body><div>ничего</div></body></html>", URL_PRODUCT),
    ).toThrow(InvalidScrapedDataError);
  });
});

describe("TargetScraperAdapter", () => {
  it("запрашивает HTML без встроенного экстрактора", async () => {
    const server = await MockServer.start();
    server.respond("/", {
      status: 200,
      body: TARGET_HTML,
      headers: { "content-type": "text/html", cb_status: "200", original_status: "200" },
    });

    try {
      const client = new CrawlbaseClient({
        token: "cb-test-token",
        baseUrl: server.url,
        timeoutMs: 5_000,
      });
      const adapter = new TargetScraperAdapter(client);
      const item = await adapter.fetch(URL_PRODUCT);

      const query = new URL(server.requests[0]?.path ?? "", "http://mock").searchParams;
      expect(query.get("scraper")).toBeNull();
      expect(query.get("url")).toBe(URL_PRODUCT);

      expect(item.name).toBe("Doll House Playset");
      expect(item.originalPrice).toBe(19.99);
    } finally {
      await server.close();
    }
  });

  it("пустой ответ провайдера — InvalidScrapedDataError", async () => {
    const server = await MockServer.start();
    server.respond("/", {
      status: 200,
      body: "",
      headers: { "content-type": "text/html", cb_status: "207" },
    });

    try {
      const client = new CrawlbaseClient({
        token: "cb-test-token",
        baseUrl: server.url,
        timeoutMs: 5_000,
      });
      const adapter = new TargetScraperAdapter(client);

      await expect(adapter.fetch(URL_PRODUCT)).rejects.toBeInstanceOf(
        InvalidScrapedDataError,
      );
    } finally {
      await server.close();
    }
  });
});
