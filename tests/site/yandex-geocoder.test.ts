// Разбор ответа Яндекс Геокодера: координаты и части адреса.

import { describe, expect, it } from "vitest";
import { parseYandexGeoObject } from "@/lib/yandex-geocoder";

describe("parseYandexGeoObject", () => {
  it("достаёт координаты, регион, город, улицу, дом и индекс", () => {
    const data = {
      response: {
        GeoObjectCollection: {
          featureMember: [
            {
              GeoObject: {
                Point: { pos: "37.617635 55.755814" },
                metaDataProperty: {
                  GeocoderMetaData: {
                    precision: "exact",
                    Address: {
                      postal_code: "101000",
                      Components: [
                        { kind: "country", name: "Россия" },
                        { kind: "province", name: "Москва" },
                        { kind: "locality", name: "Москва" },
                        { kind: "street", name: "улица Тверская" },
                        { kind: "house", name: "1" },
                      ],
                    },
                  },
                },
              },
            },
          ],
        },
      },
    };
    expect(parseYandexGeoObject(data)).toEqual({
      lat: 55.755814,
      lon: 37.617635,
      precision: "exact",
      region: "Москва",
      city: "Москва",
      street: "улица Тверская",
      house: "1",
      postalCode: "101000",
      regionOptions: [],
    });
  });

  it("федеральный округ в province заменяется областью из area", () => {
    const data = {
      response: {
        GeoObjectCollection: {
          featureMember: [
            {
              GeoObject: {
                Point: { pos: "39.965858 48.326649" },
                metaDataProperty: {
                  GeocoderMetaData: {
                    precision: "exact",
                    Address: {
                      Components: [
                        { kind: "country", name: "Россия" },
                        { kind: "province", name: "Южный федеральный округ" },
                        { kind: "province", name: "Ростовская область" },
                        { kind: "area", name: "городской округ Донецк" },
                        { kind: "locality", name: "Донецк" },
                        { kind: "street", name: "улица Казакова" },
                        { kind: "house", name: "72" },
                      ],
                    },
                  },
                },
              },
            },
          ],
        },
      },
    };
    expect(parseYandexGeoObject(data)).toMatchObject({
      region: "Ростовская область",
      city: "Донецк",
    });
  });

  it("разные регионы у совпадений -> регион не заполняется", () => {
    const make = (region: string, locality: string) => ({
      GeoObject: {
        Point: { pos: "35.0 57.0" },
        metaDataProperty: {
          GeocoderMetaData: {
            precision: "exact",
            Address: {
              Components: [
                { kind: "country", name: "Россия" },
                { kind: "province", name: region },
                { kind: "locality", name: locality },
                { kind: "street", name: "Центральная улица" },
                { kind: "house", name: "4" },
              ],
            },
          },
        },
      },
    });
    const data = {
      response: {
        GeoObjectCollection: {
          featureMember: [
            make("Тверская область", "Савино"),
            make("Новгородская область", "Савино"),
            make("Смоленская область", "Мошкино"),
          ],
        },
      },
    };
    // Подсказка города отсекает чужие совпадения по улице
    expect(parseYandexGeoObject(data, "Савино")).toMatchObject({
      region: "",
      city: "",
      regionOptions: ["Тверская область", "Новгородская область"],
    });
    expect(parseYandexGeoObject(data)?.regionOptions).toContain("Смоленская область");
  });

  it("пустой ответ -> null", () => {
    expect(parseYandexGeoObject({})).toBeNull();
    expect(parseYandexGeoObject(null)).toBeNull();
  });
});
