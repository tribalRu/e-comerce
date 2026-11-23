import { describe, expect, it, vi } from "vitest";
import { StubScraperAdapter } from "../../../src/lib/scrapers/stub";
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
});
