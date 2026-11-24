import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import { processImages, type ProcessImagesResult } from "../../src/lib/images";
import { env } from "../../src/lib/env";
import { FakeSite } from "./helpers/fake-site";
import type { NormalizedItem } from "../../src/lib/scrapers";

/**
 * Изображения (Этап 6) — `processImages` против локального сервера картинок
 * (LocalDiskStorage во временной директории) и поддельного сайта:
 * дубликаты по хешу/url — один раз приняты и сохранены, повтор — idempotent.
 */

describe("processImages — интеграция (Этап 8b, Часть A)", () => {
  let site: FakeSite;
  const originalSiteUrl = process.env.SITE_INTERNAL_URL ?? "";

  beforeAll(async () => {
    site = await FakeSite.start();
    // processImages → registerImages использует env.SITE_INTERNAL_URL: направляем на фейковый сайт.
    (env as unknown as { SITE_INTERNAL_URL: string }).SITE_INTERNAL_URL = site.url;
  });

  afterAll(async () => {
    (env as unknown as { SITE_INTERNAL_URL: string }).SITE_INTERNAL_URL = originalSiteUrl;
    await site.close();
  });

  it("дубликаты: повторный вызов не регистрирует повторно", async () => {
    const item: NormalizedItem = {
      name: "Товар с изображениями",
      sourceUrl: "https://amazon.com/dp/B-IMG-A",
      source: "amazon",
      images: [{ url: `${site.url}/images/img-a-1.jpg`, alt: "Картинка" }],
    };
    const productId = 1;

    const first: ProcessImagesResult = await processImages(item, productId);
    expect(first.accepted, `failed=${JSON.stringify(first.failed)} skipped=${JSON.stringify(first.skipped)}`).toBe(1);
    expect(first.downloaded).toBe(1);
    expect(first.registered).toBe(1);

    const second: ProcessImagesResult = await processImages(item, productId);
    expect(second.registered).toBe(0);
    expect(site.getProductImages(productId)).toHaveLength(1);
  });
});

describe("processImages — Content-Type отсутствует + magic bytes (А25)", () => {
  let site: FakeSite;

  beforeAll(async () => {
    site = await FakeSite.start();
    // registerImages → siteApi использует env.SITE_INTERNAL_URL: направляем на фейковый сайт.
    (env as unknown as { SITE_INTERNAL_URL: string }).SITE_INTERNAL_URL = site.url;
  });

  afterAll(async () => {
    (env as unknown as { SITE_INTERNAL_URL: string }).SITE_INTERNAL_URL = "http://127.0.0.1:41998";
    await site.close();
  });

  async function serve(body: Buffer, contentType?: string): Promise<{ url: string; close: () => Promise<void> }> {
    const server = http.createServer((_req, res) => {
      if (contentType) res.setHeader("content-type", contentType);
      res.writeHead(200);
      res.end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("test server не поднялся");
    return {
      url: `http://127.0.0.1:${address.port}/img.png`,
      close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    };
  }

  it("Content-Type отсутствует + валидные magic bytes — принято", async () => {
    const png = await fetch(`${site.url}/images/a.png`).then((r) => r.arrayBuffer());
    const served = await serve(Buffer.from(png));
    try {
      const item: NormalizedItem = {
        name: "Товар без Content-Type",
        sourceUrl: "https://amazon.com/dp/B0IMG-NOCT",
        source: "amazon",
        images: [{ url: served.url, alt: "img" }],
      };
      const result: ProcessImagesResult = await processImages(item, 501);
      expect(result.accepted).toBeGreaterThanOrEqual(1);
    } finally {
      await served.close();
    }
  });

  it("Content-Type отсутствует + невалидные magic bytes — отклонено (missing_content_type_invalid_body)", async () => {
    const served = await serve(Buffer.from("<html>not an image</html>"));
    try {
      const item: NormalizedItem = {
        name: "Товар без Content-Type — битые байты",
        sourceUrl: "https://amazon.com/dp/B0IMG-NOCT2",
        source: "amazon",
        images: [{ url: served.url, alt: "img" }],
      };
      const result: ProcessImagesResult = await processImages(item, 502);
      expect(result.accepted).toBe(0);
      expect(["missing_content_type_invalid_body", "blocked_html"]).toContain(result.failed[0]?.reason);
    } finally {
      await served.close();
    }
  });
});

