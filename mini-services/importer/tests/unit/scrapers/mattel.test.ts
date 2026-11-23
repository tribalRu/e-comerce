import { describe, expect, it } from "vitest";
import { parseMattelPage } from "../../../src/lib/scrapers/mattel";
import { InvalidScrapedDataError } from "../../../src/lib/scrapers/base";
import { MATTEL_BARBIE_FIXTURE, MATTEL_MONSTER_HIGH_FIXTURE, loadFixtureJson } from "../../helpers/fixtures";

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
});
