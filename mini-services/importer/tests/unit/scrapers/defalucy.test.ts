// Defa Lucy: разбор реальной страницы (JSON-LD + строки характеристик).

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseDefaLucyPage, parseDefaLucySpecs } from "../../../src/lib/scrapers/defalucy";

const html = readFileSync(
  path.join(process.cwd(), "tests", "fixtures", "defalucy-page.html"),
  "utf8",
);
const URL_PRODUCT = "https://defalucy.com/products/series-chelsea-model-no-01";

describe("parseDefaLucyPage", () => {
  const item = parseDefaLucyPage(html, URL_PRODUCT);

  it("имя, источник и ссылка из JSON-LD", () => {
    expect(item.name).toBe("SERIES CHELSEA Model NO.01");
    expect(item.source).toBe("defalucy");
    expect(item.sourceUrl).toBe(URL_PRODUCT);
  });

  it("цена, валюта и SKU производителя", () => {
    expect(item.originalPrice).toBe(95);
    expect(item.originalCurrency).toBe("USD");
    expect(item.sourceCodes).toMatchObject({ sku: "DL023A" });
  });

  it("характеристики из описания", () => {
    expect(item.specs).toMatchObject({
      editionSize: 650,
      hairColor: "Golden Blond",
      hairMaterial: "Saran",
      eyelashes: "Rooted Saran",
      sculpt: "DF04",
      skinTone: "Snow",
      articulation: "14 точек артикуляции",
    });
    expect(String(item.specs?.bodyType)).toContain("GlamFlex");
    expect(String(item.specs?.fashion)).toContain("Black Mini Dress");
    expect(String(item.specs?.accessories)).toContain("Black Hosiery");
  });

  it("картинки собраны", () => {
    expect(item.images.length).toBeGreaterThanOrEqual(1);
    expect(item.images[0]?.url).toMatch(/^https:\/\/defalucy\.com\//);
  });
});

describe("parseDefaLucySpecs", () => {
  it("незнакомые подписи пропускаются, пустые значения не попадают", () => {
    expect(
      parseDefaLucySpecs("Sculpt: DF04\nSomething Else: x\nHair: Saran\n"),
    ).toEqual({ sculpt: "DF04", hairMaterial: "Saran" });
  });
});
