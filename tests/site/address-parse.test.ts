// Разбор адреса ПВЗ из виджетов: область, город и улица по отдельным полям.

import { describe, expect, it } from "vitest";
import { addressLines, parseAddressParts, splitCityAddress } from "@/lib/address";

describe("parseAddressParts", () => {
  it("разбирает готовую строку на части для формы", () => {
    expect(
      parseAddressParts("Томская область, село Тимирязевское, улица Некрасова, 4, индекс 644123"),
    ).toEqual({
      index: "644123",
      region: "Томская область",
      city: "Тимирязевское",
      street: "улица Некрасова, 4",
      line2: "",
    });
  });

  it("пустая строка → пустые части", () => {
    expect(parseAddressParts("")).toEqual({
      index: "",
      region: "",
      city: "",
      street: "",
      line2: "",
    });
  });
});

describe("addressLines", () => {
  it("индекс, область, город, улица с домом - по строкам", () => {
    expect(
      addressLines("Томская область, село Тимирязевское, улица Некрасова, 4, индекс 644123"),
    ).toEqual(["644123", "Томская область", "село Тимирязевское", "улица Некрасова, 4"]);
  });

  it("без индекса и области", () => {
    expect(addressLines("Хабаровск, Большая улица, 97A")).toEqual([
      "Хабаровск",
      "Большая улица, 97A",
    ]);
  });

  it("пустой адрес → пустые строки", () => {
    expect(addressLines("")).toEqual([]);
  });
});

describe("splitCityAddress", () => {
  it("город после области", () => {
    expect(
      splitCityAddress("Россия, Ростовская область, Донецк, улица Казакова, 72"),
    ).toEqual({
      region: "Ростовская область",
      city: "Донецк",
      address: "улица Казакова, 72",
      extra: "",
    });
  });

  it("без запятых: город перед улицей", () => {
    expect(splitCityAddress("Донецк улица Казакова 72")).toEqual({
      region: "",
      city: "Донецк",
      address: "улица Казакова 72",
      extra: "",
    });
  });

  it("город перед улицей через запятую", () => {
    expect(splitCityAddress("Санкт-Петербург, Невский проспект, 5")).toEqual({
      region: "",
      city: "Санкт-Петербург",
      address: "Невский проспект, 5",
      extra: "",
    });
  });

  it("область и район уходят в регион", () => {
    expect(
      splitCityAddress(
        "Ленинградская область, Всеволожский район, Ёксолово, д. Ёксолово 25В (индекс 188680)",
      ),
    ).toEqual({
      region: "Ленинградская область, Всеволожский район",
      city: "Ёксолово",
      address: "д. Ёксолово 25В (индекс 188680)",
      extra: "",
    });
  });

  it("г. Москва -> Москва", () => {
    expect(splitCityAddress("г. Москва, ул. Тверская, 1")).toEqual({
      region: "",
      city: "Москва",
      address: "ул. Тверская, 1",
      extra: "",
    });
  });

  it("только улица", () => {
    expect(splitCityAddress("улица Казакова 72")).toEqual({
      region: "",
      city: "",
      address: "улица Казакова 72",
      extra: "",
    });
  });

  it("прилагательное перед улицей не считается городом", () => {
    expect(splitCityAddress("Хабаровск Большая улица 97A")).toEqual({
      region: "",
      city: "Хабаровск",
      address: "Большая улица 97A",
      extra: "",
    });
  });

  it("прилагательное перед улицей через запятую", () => {
    expect(splitCityAddress("Хабаровск, Большая, улица, 97A")).toEqual({
      region: "",
      city: "Хабаровск",
      address: "Большая, улица, 97A",
      extra: "",
    });
  });

  it("составной город сохраняется целиком", () => {
    expect(splitCityAddress("Нижний Новгород улица Ленина 5")).toEqual({
      region: "",
      city: "Нижний Новгород",
      address: "улица Ленина 5",
      extra: "",
    });
  });
});
