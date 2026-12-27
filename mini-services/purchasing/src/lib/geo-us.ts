// Подсказки для адреса форвардера в США:
//   города  — Photon (OpenStreetMap, komoot), при сбое fallback на Nominatim (OSM);
//   индексы — Zippopotam.us по паре (штат, город).
// Оба сервиса бесплатны и не требуют ключей. Ошибки/недоступность не ломают
// форму: возвращается пустой список, поля остаются обычным вводом.

import { usStateCode, usStateLabel } from "@/lib/us-states";

export interface UsCitySuggestion {
  name: string;
  state: string;
  stateCode: string;
  zip: string;
  label: string;
}

export interface UsStreetSuggestion {
  line1: string;
  city: string;
  state: string;
  stateCode: string;
  zip: string;
  label: string;
}

const CITY_CACHE_TTL_MS = 10 * 60_000;
const STREET_CACHE_TTL_MS = 15 * 60_000;
const ZIP_CACHE_TTL_MS = 30 * 60_000;
const MAX_CACHE_ENTRIES = 300;
const NOMINATIM_MIN_INTERVAL_MS = 1100;
const cityCache = new Map<string, { expires: number; items: UsCitySuggestion[] }>();
const streetCache = new Map<string, { expires: number; items: UsStreetSuggestion[] }>();
const zipCache = new Map<string, { expires: number; items: string[] }>();

// Публичный Nominatim просит не чаще 1 запроса в секунду: очередь общая
// для городов и улиц, интервал между стартами запросов — 1.1 с.
let nominatimChain: Promise<void> = Promise.resolve();
let nominatimNextAt = 0;

function scheduleNominatim<T>(task: () => Promise<T>): Promise<T> {
  const run = nominatimChain.then(async () => {
    const wait = nominatimNextAt - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    nominatimNextAt = Date.now() + NOMINATIM_MIN_INTERVAL_MS;
    return task();
  });
  nominatimChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function readCache<T>(
  cache: Map<string, { expires: number; items: T }>,
  key: string,
): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expires <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.items;
}

function writeCache<T>(
  cache: Map<string, { expires: number; items: T }>,
  key: string,
  items: T,
  ttlMs: number,
): void {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { expires: Date.now() + ttlMs, items });
}

function cityLabel(name: string, state: string, stateCode: string, zip: string): string {
  const statePart = state ? usStateLabel(state, stateCode) : stateCode;
  const tail = [statePart, zip].filter(Boolean).join(" ");
  return tail ? `${name}, ${tail}` : name;
}

function dedupeCities(items: UsCitySuggestion[]): UsCitySuggestion[] {
  const map = new Map<string, UsCitySuggestion>();
  for (const item of items) {
    const key = `${item.name.toLowerCase()}|${item.stateCode || item.state.toLowerCase()}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, item);
    } else if (!existing.zip && item.zip) {
      map.set(key, item);
    }
  }
  return [...map.values()].slice(0, 6);
}

interface PhotonFeature {
  properties?: {
    name?: string;
    housenumber?: string;
    street?: string;
    city?: string;
    town?: string;
    village?: string;
    hamlet?: string;
    state?: string;
    postcode?: string;
    countrycode?: string;
    osm_key?: string;
    osm_value?: string;
    type?: string;
  };
}

function parsePhoton(data: unknown): UsCitySuggestion[] {
  const features = (data as { features?: PhotonFeature[] } | null)?.features ?? [];
  const items: UsCitySuggestion[] = [];
  for (const feature of features) {
    const p = feature.properties;
    if (!p || p.countrycode !== "US") continue;
    if (p.osm_key !== "place") continue;
    if (!p.osm_value || !["city", "town", "village", "hamlet"].includes(p.osm_value)) continue;
    const name = (p.name || p.city || "").trim();
    if (!name) continue;
    const state = (p.state || "").trim();
    const stateCode = usStateCode(state);
    if (!state && !stateCode) continue;
    const zip = (p.postcode || "").trim();
    items.push({
      name,
      state,
      stateCode,
      zip,
      label: cityLabel(name, state, stateCode, zip),
    });
  }
  return dedupeCities(items);
}

async function fetchPhoton(query: string): Promise<UsCitySuggestion[]> {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", query);
  url.searchParams.set("limit", "20");
  url.searchParams.set("lang", "en");
  url.searchParams.set("osm_tag", "place");
  const response = await fetch(url, {
    headers: { "user-agent": "KuklaMarketPurchasing/1.0 (address city suggestions)" },
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Photon HTTP ${response.status}`);
  return parsePhoton(await response.json());
}

interface NominatimPlace {
  addresstype?: string;
  category?: string;
  type?: string;
  name?: string;
  display_name?: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    hamlet?: string;
    state?: string;
    postcode?: string;
    country_code?: string;
    road?: string;
    house_number?: string;
    pedestrian?: string;
    "ISO3166-2-lvl4"?: string;
  };
}

function parseNominatim(data: unknown): UsCitySuggestion[] {
  const places = Array.isArray(data) ? (data as NominatimPlace[]) : [];
  const items: UsCitySuggestion[] = [];
  for (const place of places) {
    const address = place.address;
    if (!address || address.country_code !== "us") continue;
    const name = (
      address.city ||
      address.town ||
      address.village ||
      address.hamlet ||
      place.name ||
      ""
    ).trim();
    if (!name) continue;
    const state = (address.state || "").trim();
    const iso = address["ISO3166-2-lvl4"] || "";
    const stateCode = usStateCode(iso) || usStateCode(state);
    if (!state && !stateCode) continue;
    const zip = (address.postcode || "").trim();
    items.push({
      name,
      state,
      stateCode,
      zip,
      label: cityLabel(name, state, stateCode, zip),
    });
  }
  return dedupeCities(items);
}

async function fetchNominatim(query: string): Promise<UsCitySuggestion[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("countrycodes", "us");
  url.searchParams.set("limit", "8");
  url.searchParams.set("accept-language", "en");
  return scheduleNominatim(async () => {
    const response = await fetch(url, {
      headers: { "user-agent": "KuklaMarketPurchasing/1.0 (address city suggestions)" },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`Nominatim HTTP ${response.status}`);
    return parseNominatim(await response.json());
  });
}

/** Подсказки городов США по введённому тексту (минимум 2 символа). */
export async function searchUsCities(query: string): Promise<UsCitySuggestion[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const cacheKey = q.toLowerCase();
  const cached = readCache(cityCache, cacheKey);
  if (cached) return cached;

  let items: UsCitySuggestion[] = [];
  try {
    items = await fetchPhoton(q);
  } catch (error) {
    console.error("US cities Photon:", error);
  }
  if (items.length === 0) {
    try {
      items = await fetchNominatim(q);
    } catch (error) {
      console.error("US cities Nominatim:", error);
    }
  }
  if (items.length > 0) writeCache(cityCache, cacheKey, items, CITY_CACHE_TTL_MS);
  return items;
}

function streetLabel(
  line1: string,
  city: string,
  state: string,
  stateCode: string,
  zip: string,
): string {
  const statePart = state ? usStateLabel(state, stateCode) : stateCode;
  return [line1, city, statePart, zip].filter(Boolean).join(", ");
}

function dedupeStreets(items: UsStreetSuggestion[]): UsStreetSuggestion[] {
  const map = new Map<string, UsStreetSuggestion>();
  for (const item of items) {
    const key = `${item.line1.toLowerCase()}|${item.city.toLowerCase()}|${item.zip}`;
    if (!map.has(key)) map.set(key, item);
  }
  return [...map.values()].slice(0, 6);
}

function parsePhotonStreets(data: unknown): UsStreetSuggestion[] {
  const features = (data as { features?: PhotonFeature[] } | null)?.features ?? [];
  const items: UsStreetSuggestion[] = [];
  for (const feature of features) {
    const p = feature.properties;
    if (!p || p.countrycode !== "US") continue;
    const houseNumber = (p.housenumber || "").trim();
    const streetName = (p.street || "").trim();
    let line1 = houseNumber && streetName ? `${houseNumber} ${streetName}` : streetName;
    if (!line1 && p.osm_key === "highway" && p.type === "street") {
      line1 = (p.name || "").trim();
    }
    if (!line1) continue;
    const city = (p.city || p.town || p.village || p.hamlet || "").trim();
    const state = (p.state || "").trim();
    const stateCode = usStateCode(state);
    if (!state && !stateCode) continue;
    const zip = (p.postcode || "").trim();
    items.push({
      line1,
      city,
      state,
      stateCode,
      zip,
      label: streetLabel(line1, city, state, stateCode, zip),
    });
  }
  return dedupeStreets(items);
}

async function fetchPhotonStreets(
  query: string,
  city: string,
  stateCode: string,
  osmTag: string | null,
): Promise<UsStreetSuggestion[]> {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", [query, city, stateCode].filter(Boolean).join(", "));
  url.searchParams.set("limit", "12");
  url.searchParams.set("lang", "en");
  if (osmTag) url.searchParams.set("osm_tag", osmTag);
  const response = await fetch(url, {
    headers: { "user-agent": "KuklaMarketPurchasing/1.0 (address street suggestions)" },
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Photon HTTP ${response.status}`);
  return parsePhotonStreets(await response.json());
}

function parseNominatimStreets(data: unknown): UsStreetSuggestion[] {
  const places = Array.isArray(data) ? (data as NominatimPlace[]) : [];
  const items: UsStreetSuggestion[] = [];
  for (const place of places) {
    const address = place.address;
    if (!address || address.country_code !== "us") continue;
    const road = (address.road || address.pedestrian || "").trim();
    const houseNumber = (address.house_number || "").trim();
    const line1 = houseNumber && road ? `${houseNumber} ${road}` : road;
    if (!line1) continue;
    const city = (address.city || address.town || address.village || address.hamlet || "").trim();
    const state = (address.state || "").trim();
    const iso = address["ISO3166-2-lvl4"] || "";
    const stateCode = usStateCode(iso) || usStateCode(state);
    if (!state && !stateCode) continue;
    const zip = (address.postcode || "").trim();
    items.push({
      line1,
      city,
      state,
      stateCode,
      zip,
      label: streetLabel(line1, city, state, stateCode, zip),
    });
  }
  return dedupeStreets(items);
}

function fetchNominatimStreets(
  query: string,
  city: string,
  state: string,
): Promise<UsStreetSuggestion[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", [query, city, state].filter(Boolean).join(", "));
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("countrycodes", "us");
  url.searchParams.set("limit", "8");
  url.searchParams.set("accept-language", "en");
  return scheduleNominatim(async () => {
    const response = await fetch(url, {
      headers: { "user-agent": "KuklaMarketPurchasing/1.0 (address street suggestions)" },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`Nominatim HTTP ${response.status}`);
    return parseNominatimStreets(await response.json());
  });
}

/**
 * Подсказки строки 1 адреса США.
 * С номером дома — Nominatim (даёт дом точечно), без номера — Photon (улицы);
 * при пустом результате или сбое — fallback на второй сервис.
 */
export async function searchUsStreets(
  query: string,
  city: string,
  state: string,
): Promise<UsStreetSuggestion[]> {
  const q = query.trim();
  const cityName = city.trim();
  const stateCode = usStateCode(state);
  if (q.length < 3 || !/[a-z]/i.test(q)) return [];
  const cacheKey = `${q.toLowerCase()}|${cityName.toLowerCase()}|${stateCode}`;
  const cached = readCache(streetCache, cacheKey);
  if (cached) return cached;

  const hasNumber = /\d/.test(q);
  const stateParam = stateCode || state.trim();
  let items: UsStreetSuggestion[] = [];
  try {
    items = hasNumber
      ? await fetchNominatimStreets(q, cityName, stateParam)
      : await fetchPhotonStreets(q, cityName, stateCode, "highway");
  } catch (error) {
    console.error(hasNumber ? "US streets Nominatim:" : "US streets Photon:", error);
  }
  if (items.length === 0) {
    try {
      items = hasNumber
        ? await fetchPhotonStreets(q, cityName, stateCode, null)
        : await fetchNominatimStreets(q, cityName, stateParam);
    } catch (error) {
      console.error(hasNumber ? "US streets Photon:" : "US streets Nominatim:", error);
    }
  }
  if (items.length > 0) writeCache(streetCache, cacheKey, items, STREET_CACHE_TTL_MS);
  return items;
}

/** ZIP-коды города США по штату и названию города (Zippopotam.us). */
export async function fetchUsZips(state: string, city: string): Promise<string[]> {
  const stateCode = usStateCode(state);
  const cityName = city.trim();
  if (!stateCode || cityName.length < 2) return [];
  const cacheKey = `${stateCode}|${cityName.toLowerCase()}`;
  const cached = readCache(zipCache, cacheKey);
  if (cached) return cached;

  try {
    const response = await fetch(
      `https://api.zippopotam.us/us/${stateCode}/${encodeURIComponent(cityName)}`,
      { signal: AbortSignal.timeout(5000), cache: "no-store" },
    );
    if (!response.ok) {
      if (response.status !== 404) console.error(`Zippopotam.us HTTP ${response.status}`);
      return [];
    }
    const data = (await response.json()) as {
      places?: Array<{ "post code"?: string }>;
    };
    const zips = [
      ...new Set(
        (data.places ?? [])
          .map((place) => (place["post code"] ?? "").trim())
          .filter((zip) => /^\d{5}(-\d{4})?$/.test(zip)),
      ),
    ].sort();
    if (zips.length > 0) writeCache(zipCache, cacheKey, zips, ZIP_CACHE_TTL_MS);
    return zips;
  } catch (error) {
    console.error("US zips Zippopotam:", error);
    return [];
  }
}
