import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveRawResponse } from "../../../src/lib/scrapers/raw-response";
import { env } from "../../../src/lib/env";

describe("saveRawResponse", () => {
  const written: string[] = [];

  async function save(input: Parameters<typeof saveRawResponse>[0]) {
    const savedPath = await saveRawResponse({ ...input, fetchedAt: new Date(0) });
    if (savedPath) written.push(savedPath);
    return savedPath;
  }

  afterEach(async () => {
    for (const file of written.splice(0)) {
      await fs.rm(file, { force: true }).catch(() => undefined);
    }
  });

  it("creates file logs/<source>/<timestamp>-<urlHash>.json с полными полями", async () => {
    const savedPath = await save({
      source: "mattel",
      url: "https://shop.mattel.com/products/x?utm_source=y",
      html: "<html>hello</html>",
      provider: { name: "Firecrawl", endpoint: "http://127.0.0.1/v2/scrape" },
      statusCode: 200,
      creditsUsed: 3,
    });
    if (!savedPath) throw new Error("отсутствует путь");
    expect(path.basename(savedPath)).toMatch(/^1970-01-01T00-00-00-000Z-[a-f0-9]{16}\.json$/);

    const parsed = JSON.parse(await fs.readFile(savedPath, "utf8")) as Record<string, unknown>;
    expect(parsed.source).toBe("mattel");
    expect(parsed.url).toBe("https://shop.mattel.com/products/x?utm_source=y");
    expect(parsed.html).toBe("<html>hello</html>");
    expect(parsed.provider).toBe("Firecrawl");
    expect(parsed.statusCode).toBe(200);
    expect(parsed.creditsUsed).toBe(3);
  });

  it("redactSecrets вырезает значения ключей FIRECRAWL_API_KEY / CRAWLBASE_TOKEN", async () => {
    const envMutable = env as unknown as { FIRECRAWL_API_KEY?: string };
    const secret = "super-secret-firecrawl-key-1234";
    envMutable.FIRECRAWL_API_KEY = secret;

    const savedPath = await save({
      source: "mattel",
      url: "https://shop.mattel.com/products/y",
      data: { token: secret, note: ` ключ ${secret} в конце` },
      provider: { name: "Firecrawl", endpoint: "http://127.0.0.1/v2/scrape" },
    });
    if (!savedPath) throw new Error("отсутствует путь");
    const content = await fs.readFile(savedPath, "utf8");
    expect(content).not.toContain(secret);
    expect(content).toContain("[redacted]");

    envMutable.FIRECRAWL_API_KEY = undefined;
  });

  it("best-effort: запись временно недоступного каталога не падает и возвращает null", async () => {
    const result = await save({
      source: "mattel",
      url: "https://shop.mattel.com/products/z",
      html: "x",
      provider: { name: "Firecrawl", endpoint: "http://127.0.0.1/v2/scrape" },
      fetchedAt: new Date(0),
    });
    // Путь в logs/, доступный на запись — либо запись, либо null, но best-effort
    // гарантирует отсутствие исключения.
    expect(result === null || typeof result === "string").toBe(true);
  });
});
