import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

