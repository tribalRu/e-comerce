import { describe, expect, it, vi } from "vitest";
import {
  WALMART_EXTRACTOR,
  WalmartScraperAdapter,
  parseWalmartProduct,
} from "../../../src/lib/scrapers/walmart";
import { CrawlbaseClient } from "../../../src/lib/scrapers/crawlbase";
import { parseExtractorBody } from "../../../src/lib/scrapers/extractor";
import { InvalidScrapedDataError } from "../../../src/lib/scrapers/base";
import { MockServer } from "../../helpers/mock-server";

/**
 * Адаптер Walmart: маппинг JSON встроенного экстрактора Crawlbase
 * (`walmart-product-details`) в NormalizedItem.
 *
 * Живые вызовы провайдера не выполняются — локальный mock-сервер.
 */

vi.mock("../../../src/lib/scrapers/raw-response", () => ({
  saveRawResponse: vi.fn(async () => null),
}));

const URL_PRODUCT =
  "https://www.walmart.com/ip/Meta-Quest-3-512GB/3551794083";

/** «Плоский» ответ — так формат описан в документации провайдера. */
const EXTRACTOR_RESPONSE = {
  product_id: "3551794083",
  title: "Meta Quest 3 512GB",
  brand: "Meta",
  price: "$649.99",
  original_price: "$699.99",
  availability: "In stock",
  rating: 4.7,
  reviews_count: 8420,
  description: "Mixed reality headset with 512 GB of storage.",
  features: ["Pancake lenses", "Full-color passthrough"],
  images: [
    "https://i5.walmartimg.com/1.jpg",
    "https://i5.walmartimg.com/2.jpg",
  ],
  specifications: { storage: "512 GB" },
  seller: "Walmart.com",
};

/**
 * Реальный ответ провайдера (живой вызов 25.11.2026): конверт с полями
 * обхода, данные товара — в `body`.
 */
const LIVE_ENVELOPE_RESPONSE = {
  original_status: 200,
  pc_status: 200,
  cb_status: 200,
  url: "https://www.walmart.com/ip/Meta-Quest-3-512GB/3551794083",
  domain_complexity: "complex_ii",
  body: {
    title:
      "Meta Quest 3 512GB | Virtual Reality — VR Headset — Includes GOLF+, TPC Sawgrass course and 1,800 in-game credits",
    price: "$599.00",
    currency: "USD",
    brand: "Visit the Meta Quest Store",
    thumbnail: "https://i5.walmartimages.com/seo/main.jpeg",
    description: "Meta Quest 3 512GB VR Headset — nearly 30% sharper resolution.",
    images: [
      "https://i5.walmartimages.com/seo/main.jpeg",
      "https://i5.walmartimages.com/asr/1.jpeg",
    ],
    soldBy: "Walmart.com",
    ratings: "4.4",
    reviewsCount: "3358",
  },
};

describe("parseWalmartProduct", () => {
  it("маппит title, бренд, цену, валюту, фото и описание", () => {
    const item = parseWalmartProduct(EXTRACTOR_RESPONSE, URL_PRODUCT);

    expect(item.name).toBe("Meta Quest 3 512GB");
    expect(item.brand).toBe("Meta");
    expect(item.originalPrice).toBe(649.99);
    expect(item.originalCurrency).toBe("USD");
    expect(item.source).toBe("walmart");
    expect(item.sourceUrl).toBe(URL_PRODUCT);
    expect(item.images.map((image) => image.url)).toEqual([
      "https://i5.walmartimg.com/1.jpg",
      "https://i5.walmartimg.com/2.jpg",
    ]);
  });

  it("цена до скидки (original_price) не сохраняется", () => {
    const item = parseWalmartProduct(EXTRACTOR_RESPONSE, URL_PRODUCT);

    expect(item.originalPrice).not.toBe(699.99);
  });

  it("описание = description + особенности (features)", () => {
    const item = parseWalmartProduct(EXTRACTOR_RESPONSE, URL_PRODUCT);

    expect(item.description).toContain("Mixed reality headset with 512 GB of storage.");
    expect(item.description).toContain("• Pancake lenses");
  });

  it("характеристики из склеенных features попадают в товар", () => {
    const item = parseWalmartProduct(
      { ...EXTRACTOR_RESPONSE, features: ["Age groupAdult", "Material typeVinyl"] },
      URL_PRODUCT,
    );

    expect(item.specs).toEqual({ ageGroups: ["Adult"], material: "Vinyl" });
  });

  it("без подписей в features — характеристики не заданы", () => {
    const item = parseWalmartProduct(EXTRACTOR_RESPONSE, URL_PRODUCT);

    expect(item.specs).toBeUndefined();
  });

  it("без title — InvalidScrapedDataError", () => {
    expect(() =>
      parseWalmartProduct({ ...EXTRACTOR_RESPONSE, title: null }, URL_PRODUCT),
    ).toThrow(InvalidScrapedDataError);
  });

  it("ответ не-объект — InvalidScrapedDataError", () => {
    expect(() => parseWalmartProduct("oops", URL_PRODUCT)).toThrow(
      InvalidScrapedDataError,
    );
  });

  it("без цены и картинок — товар без originalPrice и images", () => {
    const item = parseWalmartProduct(
      { ...EXTRACTOR_RESPONSE, price: null, images: [] },
      URL_PRODUCT,
    );

    expect(item.originalPrice).toBeUndefined();
    expect(item.originalCurrency).toBeUndefined();
    expect(item.images).toEqual([]);
    expect(item.name).toBe("Meta Quest 3 512GB");
  });

  it("без бренда и описания — товар без brand и description", () => {
    const item = parseWalmartProduct(
      {
        ...EXTRACTOR_RESPONSE,
        brand: null,
        description: null,
        features: [],
      },
      URL_PRODUCT,
    );

    expect(item.brand).toBeUndefined();
    expect(item.description).toBeUndefined();
    expect(item.name).toBe("Meta Quest 3 512GB");
    expect(item.originalPrice).toBe(649.99);
  });
});

describe("parseWalmartProduct — живой формат ответа Crawlbase", () => {
  it("читает данные из body конверта", () => {
    const payload = parseExtractorBody(
      JSON.stringify(LIVE_ENVELOPE_RESPONSE),
      "walmart",
    );

    const item = parseWalmartProduct(payload.body, URL_PRODUCT);

    expect(item.name).toBe(
      "Meta Quest 3 512GB | Virtual Reality — VR Headset — Includes GOLF+, TPC Sawgrass course and 1,800 in-game credits",
    );
    expect(item.brand).toBe("Visit the Meta Quest Store");
    expect(item.originalPrice).toBe(599);
    expect(item.originalCurrency).toBe("USD");
  });

  it("главное фото — thumbnail, далее images (дубликаты убираются)", () => {
    const payload = parseExtractorBody(
      JSON.stringify(LIVE_ENVELOPE_RESPONSE),
      "walmart",
    );

    const item = parseWalmartProduct(payload.body, URL_PRODUCT);

    expect(item.images.map((image) => image.url)).toEqual([
      "https://i5.walmartimages.com/seo/main.jpeg",
      "https://i5.walmartimages.com/asr/1.jpeg",
    ]);
  });
});

describe("WalmartScraperAdapter", () => {
  it("вызывает Crawlbase со встроенным экстрактором и возвращает товар", async () => {
    const server = await MockServer.start();
    server.respond("/", {
      status: 200,
      body: JSON.stringify(EXTRACTOR_RESPONSE),
      headers: { "content-type": "application/json", cb_status: "200" },
    });

    try {
      const client = new CrawlbaseClient({
        token: "cb-test-token",
        baseUrl: server.url,
        timeoutMs: 5_000,
      });
      const adapter = new WalmartScraperAdapter(client);
      const item = await adapter.fetch(URL_PRODUCT);

      const query = new URL(server.requests[0]?.path ?? "", "http://mock").searchParams;
      expect(query.get("scraper")).toBe(WALMART_EXTRACTOR);
      expect(query.get("url")).toBe(URL_PRODUCT);

      expect(item.name).toBe("Meta Quest 3 512GB");
      expect(item.originalPrice).toBe(649.99);
    } finally {
      await server.close();
    }
  });

  it("конверт ответа Crawlbase разбирается в товар", async () => {
    const server = await MockServer.start();
    server.respond("/", {
      status: 200,
      body: JSON.stringify(LIVE_ENVELOPE_RESPONSE),
      headers: { "content-type": "application/json", cb_status: "200" },
    });

    try {
      const client = new CrawlbaseClient({
        token: "cb-test-token",
        baseUrl: server.url,
        timeoutMs: 5_000,
      });
      const adapter = new WalmartScraperAdapter(client);
      const item = await adapter.fetch(URL_PRODUCT);

      expect(item.name).toContain("Meta Quest 3 512GB");
      expect(item.originalPrice).toBe(599);
      expect(item.originalCurrency).toBe("USD");
    } finally {
      await server.close();
    }
  });

  it("не-JSON ответ — InvalidScrapedDataError", async () => {
    const server = await MockServer.start();
    server.respond("/", {
      status: 200,
      body: "<html>not json</html>",
      headers: { "content-type": "text/html", cb_status: "200" },
    });

    try {
      const client = new CrawlbaseClient({
        token: "cb-test-token",
        baseUrl: server.url,
        timeoutMs: 5_000,
      });
      const adapter = new WalmartScraperAdapter(client);

      await expect(adapter.fetch(URL_PRODUCT)).rejects.toBeInstanceOf(
        InvalidScrapedDataError,
      );
    } finally {
      await server.close();
    }
  });
});
