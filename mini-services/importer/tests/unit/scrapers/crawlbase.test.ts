import { describe, expect, it } from "vitest";
import {
  CrawlbaseClient,
  assertCrawlbaseStatus,
  assertCrawlbaseVerdict,
} from "../../../src/lib/scrapers/crawlbase";
import {
  InvalidScrapedDataError,
  ProviderAuthError,
  ProviderNotConfiguredError,
  ProviderQuotaError,
  RateLimitError,
  ScraperError,
} from "../../../src/lib/scrapers/base";
import { MockServer } from "../../helpers/mock-server";

/**
 * Crawlbase-клиент: контракт запроса (token/url/scraper) и классификация
 * ответов по HTTP-статусу и заголовку cb_status.
 *
 * Живые вызовы провайдера не выполняются — только локальный mock-сервер.
 */

const TOKEN = "cb-test-token-0123456789";
const TARGET_URL = "https://www.amazon.com/dp/B0CHX2XFLN";

function headers(values: Record<string, string>): Headers {
  return new Headers(values);
}

describe("CrawlbaseClient — запрос", () => {
  it("передаёт token, url и scraper в query-параметрах", async () => {
    const server = await MockServer.start();
    server.respond("/", {
      status: 200,
      body: JSON.stringify({ name: "x" }),
      headers: { "content-type": "application/json", cb_status: "200" },
    });

    try {
      const client = new CrawlbaseClient({
        token: TOKEN,
        baseUrl: server.url,
        timeoutMs: 5_000,
      });
      await client.scrapeWithExtractor(TARGET_URL, "amazon-product-details");

      const request = server.requests[0];
      expect(request?.method).toBe("GET");
      const query = new URL(request?.path ?? "", "http://mock").searchParams;
      expect(query.get("token")).toBe(TOKEN);
      expect(query.get("url")).toBe(TARGET_URL);
      expect(query.get("scraper")).toBe("amazon-product-details");
    } finally {
      await server.close();
    }
  });

  it("без экстрактора параметр scraper не передаётся", async () => {
    const server = await MockServer.start();
    server.respond("/", {
      status: 200,
      body: "<html>ok</html>",
      headers: { "content-type": "text/html", cb_status: "200" },
    });

    try {
      const client = new CrawlbaseClient({
        token: TOKEN,
        baseUrl: server.url,
        timeoutMs: 5_000,
      });
      await client.scrape(TARGET_URL);

      const query = new URL(server.requests[0]?.path ?? "", "http://mock").searchParams;
      expect(query.get("scraper")).toBeNull();
      expect(query.get("url")).toBe(TARGET_URL);
    } finally {
      await server.close();
    }
  });

  it("возвращает тело, cb_status, original_status и финальный URL", async () => {
    const server = await MockServer.start();
    server.respond("/", {
      status: 200,
      body: "<html>ok</html>",
      headers: {
        "content-type": "text/html",
        cb_status: "200",
        original_status: "200",
        url: "https://www.amazon.com/dp/B0CHX2XFLN?redirect=1",
      },
    });

    try {
      const client = new CrawlbaseClient({
        token: TOKEN,
        baseUrl: server.url,
        timeoutMs: 5_000,
      });
      const result = await client.scrape(TARGET_URL);

      expect(result.body).toBe("<html>ok</html>");
      expect(result.cbStatus).toBe(200);
      expect(result.originalStatus).toBe(200);
      expect(result.finalUrl).toBe(
        "https://www.amazon.com/dp/B0CHX2XFLN?redirect=1",
      );
    } finally {
      await server.close();
    }
  });

  it("токен не попадает в endpoint (логи и сырые ответы)", async () => {
    const server = await MockServer.start();
    server.respond("/", {
      status: 200,
      body: "{}",
      headers: { "content-type": "application/json", cb_status: "200" },
    });

    try {
      const client = new CrawlbaseClient({
        token: TOKEN,
        baseUrl: server.url,
        timeoutMs: 5_000,
      });
      const result = await client.scrape(TARGET_URL);

      expect(result.endpoint).not.toContain(TOKEN);
      expect(result.endpoint).toContain("url=");
    } finally {
      await server.close();
    }
  });

  it("без токена — ProviderNotConfiguredError (повтор не поможет)", async () => {
    const client = new CrawlbaseClient({ token: "   ", baseUrl: "http://127.0.0.1:1" });

    await expect(client.scrape(TARGET_URL)).rejects.toBeInstanceOf(
      ProviderNotConfiguredError,
    );
    await expect(
      client.scrapeWithExtractor(TARGET_URL, "amazon-product-details"),
    ).rejects.toBeInstanceOf(ProviderNotConfiguredError);
  });
});

describe("CrawlbaseClient — HTTP-статусы API", () => {
  async function requestWith(status: number): Promise<void> {
    const server = await MockServer.start();
    server.respond("/", { status, body: "oops" });

    try {
      const client = new CrawlbaseClient({
        token: TOKEN,
        baseUrl: server.url,
        timeoutMs: 5_000,
      });
      await client.scrape(TARGET_URL);
    } finally {
      await server.close();
    }
  }

  it("401 — ProviderAuthError", async () => {
    await expect(requestWith(401)).rejects.toBeInstanceOf(ProviderAuthError);
  });

  it("403 — ProviderAuthError", async () => {
    await expect(requestWith(403)).rejects.toBeInstanceOf(ProviderAuthError);
  });

  it("402 — ProviderQuotaError", async () => {
    await expect(requestWith(402)).rejects.toBeInstanceOf(ProviderQuotaError);
  });

  it("429 — RateLimitError", async () => {
    await expect(requestWith(429)).rejects.toBeInstanceOf(RateLimitError);
  });

  it("400 — InvalidScrapedDataError", async () => {
    await expect(requestWith(400)).rejects.toBeInstanceOf(InvalidScrapedDataError);
  });

  it("500 — ScraperError (повтор)", async () => {
    await expect(requestWith(500)).rejects.toBeInstanceOf(ScraperError);
  });

  it("504 — ScraperError (повтор)", async () => {
    await expect(requestWith(504)).rejects.toBeInstanceOf(ScraperError);
  });
});

describe("assertCrawlbaseVerdict — вердикт из тела ответа", () => {
  it("cb_status 200 без original_status — успех", () => {
    expect(() => assertCrawlbaseVerdict(200)).not.toThrow();
  });

  it("cb_status 200 + original_status 404 — страница не найдена", () => {
    expect(() => assertCrawlbaseVerdict(200, 404)).toThrow(InvalidScrapedDataError);
  });

  it("cb_status 207 — пустой ответ сайта", () => {
    expect(() => assertCrawlbaseVerdict(207)).toThrow(InvalidScrapedDataError);
  });

  it("cb_status 704 + original_status 500 — ошибка сайта, повтор", () => {
    expect(() => assertCrawlbaseVerdict(704, 500)).toThrow(ScraperError);
  });

  it("cb_status 705 — блок сайта, повтор", () => {
    expect(() => assertCrawlbaseVerdict(705)).toThrow(ScraperError);
  });

  it("cb_status 706 — rate limit сайта", () => {
    expect(() => assertCrawlbaseVerdict(706)).toThrow(RateLimitError);
  });

  it("cb_status 503 — распознан блок/капча, повтор", () => {
    expect(() => assertCrawlbaseVerdict(503)).toThrow(ScraperError);
  });

  it("cb_status 595 — селектор не найден, повтор не поможет", () => {
    expect(() => assertCrawlbaseVerdict(595)).toThrow(InvalidScrapedDataError);
  });

  it("cb_status 599 — внутренняя ошибка Crawlbase, повтор", () => {
    expect(() => assertCrawlbaseVerdict(599)).toThrow(ScraperError);
  });
});

describe("assertCrawlbaseStatus — cb_status", () => {
  it("cb_status 200 без original_status — успех", () => {
    expect(() =>
      assertCrawlbaseStatus(200, headers({ cb_status: "200" })),
    ).not.toThrow();
  });

  it("cb_status отсутствует — решение по HTTP-статусу", () => {
    expect(() => assertCrawlbaseStatus(200, headers({}))).not.toThrow();
  });

  it("cb_status 200 + original_status 404 — страница не найдена", () => {
    expect(() =>
      assertCrawlbaseStatus(200, headers({ cb_status: "200", original_status: "404" })),
    ).toThrow(InvalidScrapedDataError);
  });

  it("cb_status 207 — пустой ответ сайта", () => {
    expect(() => assertCrawlbaseStatus(200, headers({ cb_status: "207" }))).toThrow(
      InvalidScrapedDataError,
    );
  });

  it("cb_status 704 + original_status 404 — страница не найдена", () => {
    expect(() =>
      assertCrawlbaseStatus(
        520,
        headers({ cb_status: "704", original_status: "404" }),
      ),
    ).toThrow(InvalidScrapedDataError);
  });

  it("cb_status 704 + original_status 500 — ошибка сайта, повтор", () => {
    expect(() =>
      assertCrawlbaseStatus(
        520,
        headers({ cb_status: "704", original_status: "500" }),
      ),
    ).toThrow(ScraperError);
  });

  it("cb_status 705 — блок сайта, повтор", () => {
    expect(() => assertCrawlbaseStatus(520, headers({ cb_status: "705" }))).toThrow(
      ScraperError,
    );
  });

  it("cb_status 706 — rate limit сайта", () => {
    expect(() => assertCrawlbaseStatus(520, headers({ cb_status: "706" }))).toThrow(
      RateLimitError,
    );
  });

  it("cb_status 503 — распознан блок/капча, повтор", () => {
    expect(() => assertCrawlbaseStatus(520, headers({ cb_status: "503" }))).toThrow(
      ScraperError,
    );
  });

  it("cb_status 595 — селектор не найден, повтор не поможет", () => {
    expect(() => assertCrawlbaseStatus(520, headers({ cb_status: "595" }))).toThrow(
      InvalidScrapedDataError,
    );
  });

  it("cb_status 599 — внутренняя ошибка Crawlbase, повтор", () => {
    expect(() => assertCrawlbaseStatus(520, headers({ cb_status: "599" }))).toThrow(
      ScraperError,
    );
  });

  it("ошибки уровня API классифицирует http.ts, cb_status не применяется", () => {
    expect(() =>
      assertCrawlbaseStatus(401, headers({ cb_status: "503" })),
    ).not.toThrow();
    expect(() =>
      assertCrawlbaseStatus(429, headers({ cb_status: "705" })),
    ).not.toThrow();
  });
});
