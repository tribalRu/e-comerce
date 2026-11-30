import { describe, expect, it, vi } from "vitest";
import { parseMattelPage, MattelScraperAdapter } from "../../../src/lib/scrapers/mattel";
import { FirecrawlClient } from "../../../src/lib/scrapers/firecrawl";
import { InvalidScrapedDataError } from "../../../src/lib/scrapers/base";
import { MATTEL_BARBIE_FIXTURE, MATTEL_MONSTER_HIGH_FIXTURE, loadFixtureJson } from "../../helpers/fixtures";
import { MockServer } from "../../helpers/mock-server";

// Сырой ответ не пишем на диск — тест проверяет только разбор и контракт.
vi.mock("../../../src/lib/scrapers/raw-response", () => ({
  saveRawResponse: vi.fn(async () => null),
}));

const BARBIE_URL = "https://shop.mattel.com/products/barbie-signature-dia-de-muertos-2026-ken-doll-jjx97";
const MONSTER_URL = "https://shop.mattel.com/products/monster-high-x-universal-monsters-dracula-doll-jkm50";

describe("parseMattelPage на реальных фикстурах", () => {
  it("barbie: JSON-LD первый приоритет — имя, цена, валюта, бренд, описание, фото", () => {
    const fixture = loadFixtureJson(MATTEL_BARBIE_FIXTURE);
    const item = parseMattelPage(fixture.html as string, BARBIE_URL);

    expect(item.name.length).toBeGreaterThan(0);
    expect(item.name.length).toBeLessThanOrEqual(200);
    expect(item.source).toBe("mattel");
    expect(item.sourceUrl).toBe(BARBIE_URL);
    expect(Array.isArray(item.images)).toBe(true);
    expect(item.images.length).toBeGreaterThan(0);
    for (const image of item.images) {
      expect(image.url.startsWith("https://")).toBe(true);
    }
    expect(typeof item.originalPrice).toBe("number");
    expect(["USD", "EUR", "CAD"]).toContain(item.originalCurrency ?? "");
  });

  it("monster-high: товар парсится (название не пустое, фото есть)", () => {
    const fixture = loadFixtureJson(MATTEL_MONSTER_HIGH_FIXTURE);
    const item = parseMattelPage(fixture.html as string, MONSTER_URL);
    expect(item.name.length).toBeGreaterThan(0);
    expect(item.sourceUrl).toBe(MONSTER_URL);
    expect(item.images.length).toBeGreaterThan(0);
  });

  it("пустой HTML → InvalidScrapedDataError", () => {
    expect(() => parseMattelPage("", BARBIE_URL)).toThrow(InvalidScrapedDataError);
    expect(() => parseMattelPage("   ", BARBIE_URL)).toThrow(InvalidScrapedDataError);
  });

  it("битый HTML не падает как несхемный: валидируется схема (на большом фикстуре name найден)", () => {
    // extractJsonLd проглатывает битый блок; схема normalizedItemSchema требует name.
    const html = `<html><body><script type="application/ld+json">{"@type":"Product"}</script><h1>Тестовый товар</h1></body></html>`;
    expect(() => parseMattelPage(html, BARBIE_URL)).not.toThrow();
  });

  it("обрезка названия до 200 символов (bounded)", () => {
    const html = `<html><body><script type="application/ld+json">${JSON.stringify({
      "@type": "Product",
      name: "N".repeat(500),
      image: "https://example.com/i.jpg",
    })}</script></body></html>`;
    const item = parseMattelPage(html, BARBIE_URL);
    expect(item.name).toHaveLength(200);
    expect(item.name.endsWith("…")).toBe(true);
  });
});

describe("приоритет JSON-LD над OG/meta/HTML", () => {
  const html = (jsonLd: unknown) =>
    `<html><head><meta property="og:title" content="OG Title"><meta property="og:image" content="https://og.example/x.jpg"></head>` +
    `<body><h1>Dom Name</h1><div class="product__price">120</div><div class="product__description">Dom description</div>` +
    `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script></body></html>`;

  it("имя и цена берутся из JSON-LD", () => {
    const item = parseMattelPage(
      html({
        "@type": "Product",
        name: "Json Name",
        image: "https://json.example/i.jpg",
        offers: { price: "55.00", priceCurrency: "USD" },
      }),
      BARBIE_URL,
    );
    expect(item.name).toBe("Json Name");
    expect(item.originalPrice).toBe(55);
    expect(item.originalCurrency).toBe("USD");
    expect(item.images[0].url).toBe("https://json.example/i.jpg");
  });

  it("OG перед HTML (доменные названия игнорируются без name)", () => {
    const item = parseMattelPage(html({ "@type": "Product", image: [] }), BARBIE_URL);
    expect(item.name).toBe("OG Title");
  });

  it("HTML перед DOM-селекторами при отсутствии OG и JSON-LD", () => {
    const htmlNoHead =
      `<html><body><h1>Dom Name</h1><div class="product__description">Dom description</div>` +
      `<div class="product__media"><img src="https://dom.example/i.jpg"/></div>` +
      `<div class="product__price">120</div><div itemprop="priceCurrency">USD</div></body></html>`;
    const item = parseMattelPage(htmlNoHead, BARBIE_URL);
    expect(item.name).toBe("Dom Name");
    expect(item.originalPrice).toBe(120);
    expect(item.originalCurrency).toBe("USD");
    expect(item.images.some((image) => image.url === "https://dom.example/i.jpg")).toBe(true);
  });

  it("priceSpecification поддерживается", () => {
    const item = parseMattelPage(
      html({
        "@type": "Product",
        name: "Json Name",
        offers: { priceSpecification: { price: "42.50", priceCurrency: "EUR" } },
      }),
      BARBIE_URL,
    );
    expect(item.originalPrice).toBe(42.5);
    expect(item.originalCurrency).toBe("EUR");
  });

  it("несколько скриптов ld+json: первый заполняет name/порядок, битые пропускаются", () => {
    const mixed =
      `<html><body><script type="application/ld+json">{not json</script>` +
      `<script type="application/ld+json">${JSON.stringify({ "@type": "Product", name: "Second", image: ["https://a.example/1.jpg", "https://a.example/2.jpg"] })}</script></body></html>`;
    const item = parseMattelPage(mixed, BARBIE_URL);
    expect(item.name).toBe("Second");
    expect(item.images.map((image) => image.url)).toEqual([
      "https://a.example/1.jpg",
      "https://a.example/2.jpg",
    ]);
  });

  it("бренд из JSON-LD (в виде массива и объекта с name) берётся до OG", () => {
    const asArray = parseMattelPage(html({ "@type": "Product", name: "X", brand: [{ name: "Mattel Inc" }] }), BARBIE_URL);
    expect(asArray.brand).toBe("Mattel Inc");
    const asObject = parseMattelPage(html({ "@type": "Product", name: "X", brand: { name: "Mattel Objs" } }), BARBIE_URL);
    expect(asObject.brand).toBe("Mattel Objs");
  });

  it("бренд из OG, если в JSON-LD отсутствует; из DOM, если и OG нет", () => {
    const htmlWithBrand = `<html><head><meta property="og:brand" content="OG Brand"></head><body><h1>X</h1></body></html>`;
    const fromOg = parseMattelPage(htmlWithBrand, BARBIE_URL);
    expect(fromOg.brand).toBe("OG Brand");
    const fromDom = parseMattelPage(
      `<html><body><h1>N</h1><div class="product__brand">Dom Brand</div></body></html>`,
      BARBIE_URL,
    );
    expect(fromDom.brand).toBe("Dom Brand");
  });

  it("описание из JSON-LD берётся до OG и DOM", () => {
    const fromJsonLd = parseMattelPage(html({ "@type": "Product", name: "X", description: "jsonld desc" }), BARBIE_URL);
    expect(fromJsonLd.description).toBe("jsonld desc");
  });

  it("бренд обрезается до 80 символов", () => {
    const item = parseMattelPage(html({ "@type": "Product", name: "X", brand: "B".repeat(300) }), BARBIE_URL);
    expect(item.brand).toHaveLength(80);
  });

  it("images: дубликат по URL убирается, относительные уходят в абсолют", () => {
    const item = parseMattelPage(
      `<html><head><meta property="og:image" content="https://shop.mattel.com/a.jpg"></head><body>
        <script type="application/ld+json">${JSON.stringify({ "@type": "Product", name: "X", image: "/a.jpg" })}</script>
      </body></html>`,
      "https://shop.mattel.com/products/x",
    );
    expect(item.images).toEqual([{ url: "https://shop.mattel.com/a.jpg" }]);
  });

  it("offers без цены — нет originalPrice/originalCurrency", () => {
    const htmlNoPrice = (jsonLd: unknown) =>
      `<html><head><meta property="og:brand" content="OG Brand"></head><body><h1>N</h1>` +
      `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script></body></html>`;
    const item = parseMattelPage(htmlNoPrice({ "@type": "Product", name: "X", offers: { priceSpecification: { priceCurrency: "USD" } } }), BARBIE_URL);
    expect(item.originalPrice).toBeUndefined();
    expect(item.originalCurrency).toBe("USD");
  });

  it("JSON-LD без описания: meta description; без brand: meta brand", () => {
    const item = parseMattelPage(
      `<html><head><meta property="og:title" content="Og Title"><meta property="og:brand" content="Og Brand"><meta property="og:description" content="Og description"></head><body>
        <script type="application/ld+json">${JSON.stringify({ "@type": "Product", name: "Json" })}</script>
      </body></html>`,
      BARBIE_URL,
    );
    expect(item.name).toBe("Json");
    expect(item.brand).toBe("Og Brand");
    expect(item.description).toBe("Og description");
  });

  it("meta только: валюта product:price:currency", () => {
    const item = parseMattelPage(
      `<html><head><meta property="product:price:currency" content="EUR"><meta property="og:title" content="N"></head><body></body></html>`,
      BARBIE_URL,
    );
    expect(item.originalCurrency).toBe("EUR");
  });

  it("DOM: изображения селектора товара", () => {
    const item = parseMattelPage(
      `<html><body><h1>N</h1><div class="product__media"><img src="https://dom.example/1.jpg" alt="A"/></div></body></html>`,
      BARBIE_URL,
    );
    expect(item.images).toEqual([{ url: "https://dom.example/1.jpg", alt: "A" }]);
  });

  it("offer массив: берётся первый с ценой", () => {
    const item = parseMattelPage(
      html({ "@type": "Product", name: "X", offers: [{ price: "100", priceCurrency: "RUB" }, { price: "200", priceCurrency: "USD" }] }),
      BARBIE_URL,
    );
    expect(item.originalPrice).toBe(100);
    expect(item.originalCurrency).toBe("RUB");
  });

  it("обрезка описания до 20 000", () => {
    const long = "D".repeat(21_000);
    const item = parseMattelPage(html({ "@type": "Product", name: "X", description: long }), BARBIE_URL);
    expect(item.description).toHaveLength(20_000);
    expect(item.description?.endsWith("…")).toBe(true);
  });
});

describe("mattel — доп. ветки покрытия", () => {
  it("конструктор без клиента — new MattelScraperAdapter()", () => {
    expect(new MattelScraperAdapter()).toBeInstanceOf(MattelScraperAdapter);
  });

  it("без name (JSON-LD + meta + DOM пустые) — ошибка", () => {
    expect(() => parseMattelPage("<html><body></body></html>", BARBIE_URL)).toThrow(
      InvalidScrapedDataError,
    );
  });

  it("JSON-LD: скрипт с пустым текстом — пропущен", () => {
    const item = parseMattelPage(
      `<html><body><script type="application/ld+json"></script><script type="application/ld+json">${JSON.stringify({ "@type": "Product", name: "X" })}</script></body></html>`,
      BARBIE_URL,
    );
    expect(item.name).toBe("X");
  });

  it("JSON-LD: @graph — нода ищется рекурсивно", () => {
    const item = parseMattelPage(
      `<html><body><script type="application/ld+json">${JSON.stringify({ "@graph": [{ "@type": "Product", name: "Graph" }] })}</script></body></html>`,
      BARBIE_URL,
    );
    expect(item.name).toBe("Graph");
  });

  it("JSON-LD: нестроковый @type — нода не найдена, нет name", () => {
    expect(() =>
      parseMattelPage(
        `<html><body><script type="application/ld+json">${JSON.stringify({ "@type": 123, name: "X" })}</script></body></html>`,
        BARBIE_URL,
      ),
    ).toThrow(InvalidScrapedDataError);
  });

  it("pickOffer: priceSpecification не объект — оферта игнорируется", () => {
    const item = parseMattelPage(
      `<html><body><script type="application/ld+json">${JSON.stringify({ "@type": "Product", name: "X", offers: { priceSpecification: "nope" } })}</script></body></html>`,
      BARBIE_URL,
    );
    expect(item.originalPrice).toBeUndefined();
  });
});

describe("Mattel: фото галереи товара", () => {
  it("новая галерея pv-gallery: фото товара попадают в images", () => {
    const html = `<html><body>
      <h1>Barbie Deluxe Style</h1>
      <div class="pv-gallery__photo js-gallery-photo-wrapper is-selected">
        <img class="js-gallery-photo hide-mobile" src="https://images.mattel.net/images/w_646/shop-us-prod/files/a.jpg" alt="Image 1">
      </div>
    </body></html>`;

    const item = parseMattelPage(html, BARBIE_URL);

    expect(item.images.map((image) => image.url)).toContain(
      "https://images.mattel.net/images/w_646/shop-us-prod/files/a.jpg",
    );
  });

  it("старая галерея: фото слайд-шоу (.product__slide-image) попадают в images", () => {
    const html = `<html><body>
      <h1>Barbie Deluxe Style</h1>
      <img class="image-zoom product__slide-image" src="https://images.mattel.net/image/upload/c_scale,w_800/files/b.jpg" alt="Image 1">
    </body></html>`;

    const item = parseMattelPage(html, BARBIE_URL);

    expect(item.images.map((image) => image.url)).toContain(
      "https://images.mattel.net/image/upload/c_scale,w_800/files/b.jpg",
    );
  });

  it("все og:image собираются, а не только первый", () => {
    const html = `<html><head>
        <meta property="og:image" content="https://cdn.example/1.jpg">
        <meta property="og:image" content="https://cdn.example/2.jpg">
        <meta property="og:image" content="https://cdn.example/3.jpg">
      </head><body>
        <script type="application/ld+json">${JSON.stringify({ "@type": "Product", name: "X" })}</script>
      </body></html>`;

    const item = parseMattelPage(html, BARBIE_URL);

    expect(item.images.map((image) => image.url)).toEqual(
      expect.arrayContaining([
        "https://cdn.example/1.jpg",
        "https://cdn.example/2.jpg",
        "https://cdn.example/3.jpg",
      ]),
    );
  });

  it("реальная фикстура Mattel: фото галереи, а не одна картинка", () => {
    const fixture = loadFixtureJson(MATTEL_BARBIE_FIXTURE);
    const item = parseMattelPage(fixture.html as string, BARBIE_URL);

    expect(item.images.length).toBeGreaterThanOrEqual(5);
    expect(
      item.images.some((image) => image.url.includes("images.mattel.net")),
    ).toBe(true);
  });
});

describe("MattelScraperAdapter — запрос к Firecrawl", () => {
  async function mockFirecrawl(
    body: unknown,
    status = 200,
  ): Promise<{ server: Awaited<ReturnType<typeof MockServer.start>>; adapter: MattelScraperAdapter }> {
    const server = await MockServer.start();
    server.respond("/v2/scrape", {
      status,
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    });

    const client = new FirecrawlClient({
      apiKey: "fc-test-token",
      baseUrl: server.url,
      timeoutMs: 5_000,
    });

    return { server, adapter: new MattelScraperAdapter(client) };
  }

  it("получает HTML и возвращает NormalizedItem", async () => {
    const html = `<html><body><script type="application/ld+json">${JSON.stringify({
      "@type": "Product",
      name: "Barbie Doll",
      image: "https://shop.mattel.com/img.jpg",
      offers: { price: "29.99", priceCurrency: "USD" },
    })}</script></body></html>`;

    const { server, adapter } = await mockFirecrawl({
      success: true,
      data: { rawHtml: html, metadata: { statusCode: 200 } },
    });

    try {
      const item = await adapter.fetch(BARBIE_URL);

      expect(item.name).toBe("Barbie Doll");
      expect(item.originalPrice).toBe(29.99);
      expect(item.originalCurrency).toBe("USD");
      expect(item.source).toBe("mattel");
    } finally {
      await server.close();
    }
  });

  it("страница с HTTP-ошибкой — InvalidScrapedDataError", async () => {
    const { server, adapter } = await mockFirecrawl({
      success: true,
      data: { rawHtml: "<html></html>", metadata: { statusCode: 404 } },
    });

    try {
      await expect(adapter.fetch(BARBIE_URL)).rejects.toBeInstanceOf(
        InvalidScrapedDataError,
      );
    } finally {
      await server.close();
    }
  });
});
