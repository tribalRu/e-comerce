import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchUsZips, searchUsCities, searchUsStreets } from "@/lib/geo-us";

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

describe("подсказки строки 1 адреса США", () => {
  it("с номером дома: Nominatim, house_number + road", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.hostname).toBe("nominatim.openstreetmap.org");
      expect(url.searchParams.get("q")).toBe("23 Ind, New Castle, DE");
      return jsonResponse([
        {
          address: {
            house_number: "23",
            road: "Industrial Boulevard",
            village: "Minquadale",
            state: "Delaware",
            postcode: "19720",
            country_code: "us",
            "ISO3166-2-lvl4": "US-DE",
          },
        },
        {
          address: {
            house_number: "23",
            road: "Industrial Boulevard",
            village: "Minquadale",
            state: "Delaware",
            postcode: "19720",
            country_code: "us",
            "ISO3166-2-lvl4": "US-DE",
          },
        },
      ]);
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await searchUsStreets("23 Ind", "New Castle", "Delaware (DE)");

    expect(items).toEqual([
      {
        line1: "23 Industrial Boulevard",
        city: "Minquadale",
        state: "Delaware",
        stateCode: "DE",
        zip: "19720",
        label: "23 Industrial Boulevard, Minquadale, Delaware (DE), 19720",
      },
    ]);
  });

  it("без номера дома: Photon street с osm_tag=highway", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.hostname).toBe("photon.komoot.io");
      expect(url.searchParams.get("osm_tag")).toBe("highway");
      expect(url.searchParams.get("q")).toBe("Industrial, New Castle, DE");
      return jsonResponse({
        features: [
          {
            properties: {
              osm_key: "highway",
              type: "street",
              name: "Industrial Boulevard",
              city: "Minquadale",
              state: "Delaware",
              postcode: "19720",
              countrycode: "US",
            },
          },
          {
            properties: {
              osm_key: "highway",
              type: "street",
              name: "Industrial Road",
              city: "Toronto",
              state: "Ontario",
              countrycode: "CA",
            },
          },
        ],
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await searchUsStreets("Industrial", "New Castle", "DE");

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      line1: "Industrial Boulevard",
      city: "Minquadale",
      stateCode: "DE",
      zip: "19720",
    });
  });

  it("пустой Photon → fallback на Nominatim; короткий ввод не ходит в сеть", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const hosts: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      hosts.push(url.hostname);
      if (url.hostname === "photon.komoot.io") {
        return jsonResponse({ features: [] });
      }
      return jsonResponse([
        {
          address: {
            house_number: "5",
            road: "Main Street",
            town: "Hockessin",
            state: "Delaware",
            postcode: "19707",
            country_code: "us",
            "ISO3166-2-lvl4": "US-DE",
          },
        },
      ]);
    });
    vi.stubGlobal("fetch", fetchMock);

    const items = await searchUsStreets("Main", "Hockessin", "DE");
    expect(hosts).toEqual(["photon.komoot.io", "nominatim.openstreetmap.org"]);
    expect(items[0]).toMatchObject({
      line1: "5 Main Street",
      city: "Hockessin",
      zip: "19707",
    });

    const callsBefore = fetchMock.mock.calls.length;
    await expect(searchUsStreets("Ma", "Hockessin", "DE")).resolves.toEqual([]);
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
    errorSpy.mockRestore();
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
