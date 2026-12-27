import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchUsZips, searchUsCities } from "@/lib/geo-us";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("подсказки городов США (Photon/Nominatim)", () => {
  it("берёт только US-города, дедуплицирует и предпочитает вариант с индексом", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.hostname).toBe("photon.komoot.io");
      expect(url.searchParams.get("osm_tag")).toBe("place");
      return jsonResponse({
        features: [
          {
            properties: {
              osm_key: "waterway",
              osm_value: "river",
              name: "House Creek",
              state: "Missouri",
              countrycode: "US",
            },
          },
          {
            properties: {
              osm_key: "place",
              osm_value: "town",
              name: "Hockessin",
              state: "Delaware",
              countrycode: "US",
            },
          },
          {
            properties: {
              osm_key: "place",
              osm_value: "village",
              name: "Hockessin",
              state: "Delaware",
              postcode: "19707",
              countrycode: "US",
            },
          },
          {
            properties: {
              osm_key: "place",
              osm_value: "city",
              name: "Toronto",
              state: "Ontario",
              postcode: "M5H",
              countrycode: "CA",
            },
          },
        ],
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await searchUsCities("Hock photon-test");

    expect(items).toEqual([
      {
        name: "Hockessin",
        state: "Delaware",
        stateCode: "DE",
        zip: "19707",
        label: "Hockessin, Delaware (DE) 19707",
      },
    ]);
  });

  it("при ошибке Photon переходит на Nominatim", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const hosts: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      hosts.push(url.hostname);
      if (url.hostname === "photon.komoot.io") return new Response("error", { status: 503 });
      return jsonResponse([
        {
          name: "Springfield",
          address: {
            city: "Springfield",
            state: "Illinois",
            postcode: "62701",
            country_code: "us",
            "ISO3166-2-lvl4": "US-IL",
          },
        },
      ]);
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await searchUsCities("Spring fallback-test");

    expect(hosts).toEqual(["photon.komoot.io", "nominatim.openstreetmap.org"]);
    expect(items[0]).toMatchObject({
      name: "Springfield",
      stateCode: "IL",
      zip: "62701",
      label: "Springfield, Illinois (IL) 62701",
    });
    errorSpy.mockRestore();
  });

  it("короткий запрос не обращается к сети", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(searchUsCities("H")).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("ZIP-коды города (Zippopotam.us)", () => {
  it("разбирает штат из подписи, чистит и сортирует индексы", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("https://api.zippopotam.us/us/DE/Hockessin");
      return jsonResponse({
        places: [
          { "post code": "19707" },
          { "post code": "19707" },
          { "post code": "19736" },
          { "post code": "bad" },
        ],
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const zips = await fetchUsZips("Delaware (DE)", "Hockessin");

    expect(zips).toEqual(["19707", "19736"]);
  });

  it("404 и отсутствие города дают пустой список без лишних запросов", async () => {
    const fetchMock = vi.fn(async () => new Response("not found", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchUsZips("CA", "Unknown City Test")).resolves.toEqual([]);
    await expect(fetchUsZips("Delaware (DE)", "H")).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
