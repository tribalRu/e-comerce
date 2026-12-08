import { describe, expect, it, vi } from "vitest";
import {
  AMAZON_EXTRACTOR,
  AmazonScraperAdapter,
  parseAmazonProduct,
} from "../../../src/lib/scrapers/amazon";
import { CrawlbaseClient } from "../../../src/lib/scrapers/crawlbase";
import { parseExtractorBody } from "../../../src/lib/scrapers/extractor";
import { InvalidScrapedDataError, ScraperError } from "../../../src/lib/scrapers/base";
import { MockServer } from "../../helpers/mock-server";

/**
 * Адаптер Amazon: маппинг JSON встроенного экстрактора Crawlbase
 * (`amazon-product-details`) в NormalizedItem.
 *
 * Живые вызовы провайдера не выполняются — локальный mock-сервер.
 */

vi.mock("../../../src/lib/scrapers/raw-response", () => ({
  saveRawResponse: vi.fn(async () => null),
}));

const URL_PRODUCT = "https://www.amazon.com/dp/B0CHX2XFLN";

/** «Плоский» ответ — так формат описан в документации провайдера. */
const EXTRACTOR_RESPONSE = {
  name: "Apple iPhone Silicone Case with MagSafe",
  asin: "B0CHX2XFLN",
  brand: "Apple",
  price: "$49.00",
  availability: "In Stock",
  rating: 4.7,
  reviews_count: 12483,
  main_image: "https://m.media-amazon.com/images/I/main.jpg",
  images: [
    "https://m.media-amazon.com/images/I/1.jpg",
    "https://m.media-amazon.com/images/I/2.jpg",
  ],
  features: ["MagSafe-compatible attachment", "Silicone exterior"],
  description: "Silicone exterior with a soft microfiber lining.",
  categories: ["Cell Phones & Accessories"],
};

/**
 * Реальный ответ провайдера (живой вызов 25.11.2026): конверт с полями
 * обхода, данные товара — в `body`, имена полей camelCase.
 */
const LIVE_ENVELOPE_RESPONSE = {
  original_status: 200,
  pc_status: 200,
  cb_status: 200,
  url: "https://www.amazon.com/dp/B0CHX2XFLN",
  domain_complexity: "moderate",
  body: {
    name: "Apple iPhone 15 Pro Silicone Case with MagSafe - Winter Blue",
    price: null,
    originalPrice: "",
    rawPrice: null,
    currency: null,
    canonicalUrl:
      "https://www.amazon.com/Apple-iPhone-Silicone-Case-MagSafe/dp/B0CHX2XFLN",
    brand: "Apple",
    mainImage: "https://images-na.ssl-images-amazon.com/images/I/main.jpg",
    images: ["https://images-na.ssl-images-amazon.com/images/I/1.jpg"],
    highResolutionImages: [
      "https://m.media-amazon.com/images/I/41zKCrW62YL._AC_SL1000_.jpg",
    ],
    features: ["MagSafe-compatible attachment and alignment"],
    description: "",
  },
};

describe("parseAmazonProduct", () => {
  it("маппит название, бренд, цену, валюту, фото и описание", () => {
    const item = parseAmazonProduct(EXTRACTOR_RESPONSE, URL_PRODUCT);

    expect(item.name).toBe("Apple iPhone Silicone Case with MagSafe");
    expect(item.brand).toBe("Apple");
    expect(item.originalPrice).toBe(49);
    expect(item.originalCurrency).toBe("USD");
    expect(item.source).toBe("amazon");
    expect(item.sourceUrl).toBe(URL_PRODUCT);
    expect(item.images.map((image) => image.url)).toEqual([
      "https://m.media-amazon.com/images/I/main.jpg",
      "https://m.media-amazon.com/images/I/1.jpg",
      "https://m.media-amazon.com/images/I/2.jpg",
    ]);
  });

  it("описание = description + особенности (features)", () => {
    const item = parseAmazonProduct(EXTRACTOR_RESPONSE, URL_PRODUCT);

    expect(item.description).toContain("Silicone exterior with a soft microfiber lining.");
    expect(item.description).toContain("• MagSafe-compatible attachment");
    expect(item.description).toContain("• Silicone exterior");
  });

  it("без цены — originalPrice/originalCurrency не заполнены (не ошибка)", () => {
    const item = parseAmazonProduct(
      { ...EXTRACTOR_RESPONSE, price: null },
      URL_PRODUCT,
    );

    expect(item.originalPrice).toBeUndefined();
    expect(item.originalCurrency).toBeUndefined();
    expect(item.name).toBe(EXTRACTOR_RESPONSE.name);
  });

  it("без brand и features — бренд не заполнен, описание = description", () => {
    const item = parseAmazonProduct(
      { ...EXTRACTOR_RESPONSE, brand: null, features: [] },
      URL_PRODUCT,
    );

    expect(item.brand).toBeUndefined();
    expect(item.description).toBe("Silicone exterior with a soft microfiber lining.");
  });

  it("характеристики из productInformation попадают в товар", () => {
    const item = parseAmazonProduct(
      {
        ...EXTRACTOR_RESPONSE,
        productInformation: [
          { name: "Material", value: "Vinyl" },
          { name: "Date First Available", value: "September 12, 2023" },
          { name: "ASIN", value: "B0CHX2XFLN" },
        ],
      },
      URL_PRODUCT,
    );

    expect(item.specs).toEqual({ material: "Vinyl", releaseYear: 2023 });
  });

  it("без productInformation — характеристики не заданы", () => {
    const item = parseAmazonProduct(EXTRACTOR_RESPONSE, URL_PRODUCT);

    expect(item.specs).toBeUndefined();
  });

  it("пустой brand берётся из productInformation", () => {
    const item = parseAmazonProduct(
      {
        ...EXTRACTOR_RESPONSE,
        brand: "",
        productInformation: [
          { name: "Brand Name", value: "Barbie" },
          { name: "ASIN", value: "B0G3X9GP26" },
        ],
      },
      URL_PRODUCT,
    );

    expect(item.brand).toBe("Barbie");
  });

  it("brand из body приоритетнее productInformation", () => {
    const item = parseAmazonProduct(
      {
        ...EXTRACTOR_RESPONSE,
        brand: "Mattel",
        productInformation: [{ name: "Brand Name", value: "Barbie" }],
      },
      URL_PRODUCT,
    );

    expect(item.brand).toBe("Mattel");
  });

  it("без name — InvalidScrapedDataError (повтор не поможет)", () => {
    expect(() =>
      parseAmazonProduct({ ...EXTRACTOR_RESPONSE, name: "" }, URL_PRODUCT),
    ).toThrow(ScraperError);
  });

  it("ответ не-объект — InvalidScrapedDataError", () => {
    expect(() => parseAmazonProduct([], URL_PRODUCT)).toThrow(InvalidScrapedDataError);
    expect(() => parseAmazonProduct(null, URL_PRODUCT)).toThrow(InvalidScrapedDataError);
  });

  it("название обрезается до 200 символов", () => {
    const item = parseAmazonProduct(
      { ...EXTRACTOR_RESPONSE, name: "N".repeat(500) },
      URL_PRODUCT,
    );

    expect(item.name).toHaveLength(200);
    expect(item.name.endsWith("…")).toBe(true);
  });

  it("бренд обрезается до 80 символов", () => {
    const item = parseAmazonProduct(
      { ...EXTRACTOR_RESPONSE, brand: "B".repeat(300) },
      URL_PRODUCT,
    );

    expect(item.brand).toHaveLength(80);
  });

  it("дубликаты фото по URL убираются, относительные становятся абсолютными", () => {
    const item = parseAmazonProduct(
      {
        ...EXTRACTOR_RESPONSE,
        main_image: "https://m.media-amazon.com/images/I/main.jpg",
        images: [
          "https://m.media-amazon.com/images/I/main.jpg",
          "/images/extra.jpg",
        ],
      },
      URL_PRODUCT,
    );

    expect(item.images.map((image) => image.url)).toEqual([
      "https://m.media-amazon.com/images/I/main.jpg",
      "https://www.amazon.com/images/extra.jpg",
    ]);
  });
});

describe("parseAmazonProduct — живой формат ответа Crawlbase", () => {
  it("читает данные из body конверта", () => {
    const payload = parseExtractorBody(
      JSON.stringify(LIVE_ENVELOPE_RESPONSE),
      "amazon",
    );

    const item = parseAmazonProduct(payload.body, URL_PRODUCT);

    expect(item.name).toBe(
      "Apple iPhone 15 Pro Silicone Case with MagSafe - Winter Blue",
    );
    expect(item.brand).toBe("Apple");
    expect(item.originalPrice).toBeUndefined();
    expect(item.originalCurrency).toBeUndefined();
    expect(item.description).toBe("• MagSafe-compatible attachment and alignment");
  });

  it("главное фото — mainImage, далее highResolutionImages и images", () => {
    const payload = parseExtractorBody(
      JSON.stringify(LIVE_ENVELOPE_RESPONSE),
      "amazon",
    );

    const item = parseAmazonProduct(payload.body, URL_PRODUCT);

    expect(item.images.map((image) => image.url)).toEqual([
      "https://images-na.ssl-images-amazon.com/images/I/main.jpg",
      "https://m.media-amazon.com/images/I/41zKCrW62YL._AC_SL1000_.jpg",
      "https://images-na.ssl-images-amazon.com/images/I/1.jpg",
    ]);
  });

  it("цена берётся из price, originalPrice провайдера (до скидки) игнорируется", () => {
    const payload = parseExtractorBody(
      JSON.stringify({
        ...LIVE_ENVELOPE_RESPONSE,
        body: {
          ...LIVE_ENVELOPE_RESPONSE.body,
          price: "$39.99",
          originalPrice: "$49.99",
          currency: "USD",
        },
      }),
      "amazon",
    );

    const item = parseAmazonProduct(payload.body, URL_PRODUCT);

    expect(item.originalPrice).toBe(39.99);
    expect(item.originalCurrency).toBe("USD");
  });
});

describe("AmazonScraperAdapter", () => {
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
      const adapter = new AmazonScraperAdapter(client);
      const item = await adapter.fetch(URL_PRODUCT);

      const query = new URL(server.requests[0]?.path ?? "", "http://mock").searchParams;
      expect(query.get("scraper")).toBe(AMAZON_EXTRACTOR);
      expect(query.get("url")).toBe(URL_PRODUCT);

      expect(item.name).toBe(EXTRACTOR_RESPONSE.name);
      expect(item.originalPrice).toBe(49);
      expect(item.originalCurrency).toBe("USD");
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
      const adapter = new AmazonScraperAdapter(client);
      const item = await adapter.fetch(URL_PRODUCT);

      expect(item.name).toBe(
        "Apple iPhone 15 Pro Silicone Case with MagSafe - Winter Blue",
      );
      expect(item.brand).toBe("Apple");
    } finally {
      await server.close();
    }
  });

  it("cb_status в теле ответа учитывается: 404 — страница не найдена", async () => {
    const server = await MockServer.start();
    server.respond("/", {
      status: 200,
      body: JSON.stringify({
        original_status: 404,
        cb_status: 200,
        body: { name: null },
      }),
      headers: { "content-type": "application/json" },
    });

    try {
      const client = new CrawlbaseClient({
        token: "cb-test-token",
        baseUrl: server.url,
        timeoutMs: 5_000,
      });
      const adapter = new AmazonScraperAdapter(client);

      await expect(adapter.fetch(URL_PRODUCT)).rejects.toBeInstanceOf(
        InvalidScrapedDataError,
      );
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
      const adapter = new AmazonScraperAdapter(client);

      await expect(adapter.fetch(URL_PRODUCT)).rejects.toBeInstanceOf(
        InvalidScrapedDataError,
      );
    } finally {
      await server.close();
    }
  });

  it("код Mattel берётся из Model Number при Manufacturer Mattel", () => {
    const item = parseAmazonProduct(
      {
        name: "Barbie Teela",
        productInformation: [
          { name: "Manufacturer", value: "Mattel" },
          { name: "Model Number", value: "JKG65" },
          { name: "UPC", value: "194735349357" },
        ],
      },
      URL_PRODUCT,
    );
    expect(item.sourceCodes).toEqual({ mattel: "JKG65", upc: "194735349357" });
  });

  it("без Manufacturer Mattel код mattel не выдумывается", () => {
    const item = parseAmazonProduct(
      {
        name: "Кукла",
        productInformation: [{ name: "Model Number", value: "ABC123" }],
      },
      URL_PRODUCT,
    );
    expect(item.sourceCodes?.mattel).toBeUndefined();
  });

  it("страница без таблицы атрибутов и бренда → ScraperError (повторяемо)", () => {
    expect(() => parseAmazonProduct({ name: "Кукла" }, URL_PRODUCT)).toThrow(ScraperError);
  });
});
