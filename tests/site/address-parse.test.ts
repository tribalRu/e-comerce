// Разбор адреса ПВЗ из виджетов: город отдельно от строки адреса.

import { describe, expect, it } from "vitest";
import { splitCityAddress } from "@/lib/address";

describe("splitCityAddress", () => {
  it("город после области", () => {
    expect(
      splitCityAddress("Россия, Ростовская область, Донецк, улица Казакова, 72"),
    ).toEqual({ city: "Донецк", address: "улица Казакова, 72" });
  });

  it("без запятых: город перед улицей", () => {
    expect(splitCityAddress("Донецк улица Казакова 72")).toEqual({
      city: "Донецк",
      address: "улица Казакова 72",
    });
  });

  it("город перед улицей через запятую", () => {
    expect(splitCityAddress("Санкт-Петербург, Невский проспект, 5")).toEqual({
      city: "Санкт-Петербург",
      address: "Невский проспект, 5",
    });
  });

  it("район пропускается, префикс города срезается", () => {
    expect(
      splitCityAddress(
        "Ленинградская область, Всеволожский район, Ёксолово, д. Ёксолово 25В (индекс 188680)",
      ),
    ).toEqual({
      city: "Ёксолово",
      address: "д. Ёксолово 25В (индекс 188680)",
    });
  });

  it("г. Москва -> Москва", () => {
    expect(splitCityAddress("г. Москва, ул. Тверская, 1")).toEqual({
      city: "Москва",
      address: "ул. Тверская, 1",
    });
  });

  it("город не выделяется - адрес без изменений", () => {
    expect(splitCityAddress("улица Казакова 72")).toEqual({
      city: "",
      address: "улица Казакова 72",
    });
  });
});
