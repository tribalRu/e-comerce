import { describe, expect, it, vi } from "vitest";
import { StubScraperAdapter, SLOW_SCRAPE_DELAY_MS } from "../../../src/lib/scrapers/stub";
import { InvalidScrapedDataError, RateLimitError, ScraperError } from "../../../src/lib/scrapers/base";
import { STUB_MARKERS } from "../../helpers/stub-markers";

describe("StubScraperAdapter", () => {
  const adapter = new StubScraperAdapter();
  const url = "https://shop.mattel.com/products/normal-page-mm";

  it("возвращает нормализованный товар (имя, фото, цена, валюта, источник)", async () => {
    const item = await adapter.fetch(url);
    expect(item.name.length).toBeGreaterThan(0);
    expect(item.name.length).toBeLessThanOrEqual(200);
    expect(item.source).toBe("mattel");
    expect(item.sourceUrl).toBe(url);
    expect(item.images.length).toBeGreaterThan(0);
    expect(item.images[0].url.startsWith("https://")).toBe(true);
    expect(item.originalPrice).toBeGreaterThanOrEqual(10);
    expect(item.originalCurrency).toBe("USD");
  });

  it("fail-invalid → InvalidScrapedDataError", async () => {
    await expect(adapter.fetch(`https://shop.mattel.com/products/${STUB_MARKERS.failInvalid}`)).rejects.toBeInstanceOf(
      InvalidScrapedDataError,
    );
  });

  it("fail-ratelimit → RateLimitError", async () => {
    await expect(adapter.fetch(`https://shop.mattel.com/products/${STUB_MARKERS.failRatelimit}`)).rejects.toBeInstanceOf(
      RateLimitError,
    );
  });

  it("fail-5xx → ScraperError", async () => {
    await expect(adapter.fetch(`https://shop.mattel.com/products/${STUB_MARKERS.fail5xx}`)).rejects.toBeInstanceOf(
      ScraperError,
    );
  });

  it("no-price → без originalPrice", async () => {
    const item = await adapter.fetch(`https://shop.mattel.com/products/${STUB_MARKERS.noPrice}`);
    expect(item.originalPrice).toBeUndefined();
  });

  it("маркеры детерминированы: повторный fetch не меняет имя/цену", async () => {
    const first = await adapter.fetch(url);
    const second = await adapter.fetch(url);
    expect(second.name).toBe(first.name);
    expect(second.originalPrice).toBe(first.originalPrice);
  });

  it("refresh-new-images: повторный fetch возвращает второе изображение", async () => {
    const adapter = new StubScraperAdapter();
    const imageUrl = "https://shop.mattel.com/products/refresh-new-images-mm";
    const first = await adapter.fetch(imageUrl);
    expect(first.images).toHaveLength(1);
    const second = await adapter.fetch(imageUrl);
    expect(second.images).toHaveLength(2);
  });

  it("refresh-new-price: повторный fetch увеличивает цену на 100", async () => {
    const adapter = new StubScraperAdapter();
    const priceUrl = "https://shop.mattel.com/products/refresh-new-price-mm";
    const first = await adapter.fetch(priceUrl);
    const second = await adapter.fetch(priceUrl);
    expect(second.originalPrice).toBe((first.originalPrice ?? 0) + 100);
  });

  it("slow: fetch с маркером slow ждёт и возвращает товар", async () => {
    const adapter = new StubScraperAdapter();
    const slowUrl = "https://shop.mattel.com/products/slow-mm";
    const started = Date.now();
    const item = await adapter.fetch(slowUrl);
    expect(Date.now() - started).toBeGreaterThanOrEqual(SLOW_SCRAPE_DELAY_MS - 100);
    expect(item.name.length).toBeGreaterThan(0);
  });
});
