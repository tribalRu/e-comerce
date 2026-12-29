import { describe, expect, it } from "vitest";
import { currencyForCountry, searchCurrencies } from "@/lib/currencies";

describe("справочник валют", () => {
  it("подставляет валюту по стране поставщика", () => {
    expect(currencyForCountry("US")).toBe("USD");
    expect(currencyForCountry("DE")).toBe("EUR");
    expect(currencyForCountry("GB")).toBe("GBP");
    expect(currencyForCountry("CN")).toBe("CNY");
    expect(currencyForCountry("Германия")).toBe("EUR");
    expect(currencyForCountry("США")).toBe("USD");
    expect(currencyForCountry("")).toBe("");
    expect(currencyForCountry("ZZ")).toBe("");
  });

  it("ищет валюты по коду и названию", () => {
    expect(searchCurrencies("")[0]?.code).toBe("USD");
    expect(searchCurrencies("eur")[0]).toMatchObject({ code: "EUR" });
    expect(searchCurrencies("евро")[0]).toMatchObject({ code: "EUR" });
    expect(searchCurrencies("фунт")[0]).toMatchObject({ code: "GBP" });
    expect(searchCurrencies("нет такой")).toEqual([]);
  });
});
