import { describe, expect, it } from "vitest";
import { extractSourceCodes, mergeSourceCodes } from "../../../src/lib/scrapers/source-codes";

/**
 * Коды площадок из URL (этап 9): ASIN/TCIN/DPCI/itemId/артикул Mattel —
 * детерминированно, без запросов к источнику.
 */

describe("extractSourceCodes", () => {
  it("Amazon: ASIN из /dp/ и /gp/product/", () => {
    expect(extractSourceCodes("amazon", "https://www.amazon.com/dp/B0ABCD1234?tag=x")).toEqual({
      amazon: "B0ABCD1234",
    });
    expect(
      extractSourceCodes("amazon", "https://www.amazon.com/gp/product/B0XYZABC12/ref=s9"),
    ).toEqual({ amazon: "B0XYZABC12" });
  });

  it("Target: TCIN из /A-<цифры>, DPCI из query", () => {
    expect(extractSourceCodes("target", "https://www.target.com/p/doll/-/A-87654321")).toEqual({
      target: "87654321",
    });
    expect(
      extractSourceCodes("target", "https://www.target.com/p/doll/-/A-12345678?DPCI=012-05-099"),
    ).toEqual({ target: "12345678" });
  });

  it("Walmart: item id из /ip/<slug>/<id>", () => {
    expect(extractSourceCodes("walmart", "https://www.walmart.com/ip/doll-set/1234567890")).toEqual({
      walmart: "1234567890",
    });
  });

  it("Mattel: артикул из /product/<SKU>.html", () => {
    expect(extractSourceCodes("mattel", "https://www.mattel.com/en-us/product/hkt68.html")).toEqual({
      mattel: "HKT68",
    });
  });

  it("Mattel: артикул — хвостовой токен слага /products/<name>-<sku>", () => {
    expect(
      extractSourceCodes(
        "mattel",
        "https://creations.mattel.com/products/monster-high-skullector-krampus-doll-jkm52",
      ),
    ).toEqual({ mattel: "JKM52" });
    expect(
      extractSourceCodes(
        "mattel",
        "https://creations.mattel.com/products/barbie-signature-2026-holiday-barbie-doll-5-jjx74",
      ),
    ).toEqual({ mattel: "JJX74" });
    expect(
      extractSourceCodes("mattel", "https://creations.mattel.com/products/jkm52"),
    ).toEqual({ mattel: "JKM52" });
  });

  it("Mattel: хвост слага без артикула — код не выдумывается", () => {
    expect(
      extractSourceCodes("mattel", "https://creations.mattel.com/products/monster-high-pink-chase"),
    ).toEqual({});
    expect(
      extractSourceCodes("mattel", "https://creations.mattel.com/products/holiday-barbie-2026"),
    ).toEqual({});
  });

  it("чужой источник или URL без кода — пустой объект", () => {
    expect(extractSourceCodes("amazon", "https://www.amazon.com/s?k=dolls")).toEqual({});
    expect(extractSourceCodes("youloveit", "https://www.youloveit.com/anything/")).toEqual({});
  });

  it("битый URL — пустой объект без исключения", () => {
    expect(extractSourceCodes("amazon", "not a url")).toEqual({});
  });
});

describe("mergeSourceCodes", () => {
  it("адаптер приоритетнее URL-кодов", () => {
    expect(
      mergeSourceCodes({ amazon: "B0URLCODE12" }, { amazon: "B0PAGECODE", upc: "0887961701234" }),
    ).toEqual({ amazon: "B0PAGECODE", upc: "0887961701234" });
  });

  it("URL-коды добавляются для площадок, где адаптер молчит", () => {
    expect(mergeSourceCodes({ amazon: "B0URLCODE12" }, { upc: "0887961701234" })).toEqual({
      amazon: "B0URLCODE12",
      upc: "0887961701234",
    });
  });

  it("адаптер без кодов — только URL-коды", () => {
    expect(mergeSourceCodes({ target: "87654321" }, undefined)).toEqual({ target: "87654321" });
  });
});
