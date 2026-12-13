// Запросы к API Геокодера Яндекса (только серверная сторона).
//
// Ключ YANDEX_GEOCODER_API_KEY обязателен; если задан
// YANDEX_GEOCODER_SIGNING_SECRET, запрос подписывается по документации
// Яндекс Карт (HMAC-SHA256 от времени и пути).

import { createHmac } from "node:crypto";

export interface YandexGeocodeResult {
  lat: number;
  lon: number;
  /** exact | number | near | range | street | other */
  precision: string;
  /** Область/край/республика из ответа */
  region: string;
  /** Город/населённый пункт */
  city: string;
  street: string;
  house: string;
  postalCode: string;
  /** Регионы-кандидаты, если совпадения расходятся (для подсказки в форме) */
  regionOptions: string[];
}

interface GeoObjectData {
  Point?: { pos?: string };
  metaDataProperty?: {
    GeocoderMetaData?: {
      precision?: string;
      Address?: {
        postal_code?: string;
        Components?: { kind?: string; name?: string }[];
      };
    };
  };
}

interface YandexGeocoderResponse {
  response?: {
    GeoObjectCollection?: {
      featureMember?: { GeoObject?: GeoObjectData }[];
    };
  };
}

// Подпись запроса (алгоритм из документации):
// base64url(HMAC_SHA256(HMAC_SHA256(secret, timestamp), pathAndQuery)).
// Секрет в кабинете выдаётся в base64url и здесь декодируется.
export function signYandexPath(path: string, secret: string): string {
  const key = Buffer.from(secret, "base64url");
  // Время округляется до часа: подпись живёт час (до трёх по факту)
  const timestamp = `${new Date().toISOString().slice(0, 13)}:00:00Z`;
  const temporal = createHmac("sha256", key).update(timestamp).digest();
  const signature = createHmac("sha256", temporal).update(path).digest("base64url");
  return `${path}&signature=${signature}`;
}

/** Один объект ответа: координаты, страна и части адреса. */
function parseGeoObject(
  object: GeoObjectData | undefined,
): (Omit<YandexGeocodeResult, "regionOptions"> & { country: string }) | null {
  const [lonRaw, latRaw] = (object?.Point?.pos ?? "").split(" ");
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const meta = object?.metaDataProperty?.GeocoderMetaData;
  const components = meta?.Address?.Components ?? [];
  const component = (kind: string): string =>
    components.find((item) => item.kind === kind)?.name ?? "";

  // В province может лежать и федеральный округ, и сама область:
  // берём последнюю не-округ запись, иначе area
  const provinces = components
    .filter((item) => item.kind === "province")
    .map((item) => item.name ?? "")
    .filter((name) => name && !/федеральный округ/i.test(name));

  return {
    lat,
    lon,
    precision: meta?.precision ?? "",
    region: provinces.at(-1) ?? component("area"),
    city: component("locality"),
    street: component("street"),
    house: component("house"),
    postalCode: meta?.Address?.postal_code ?? "",
    country: component("country"),
  };
}

function normalizeCity(value: string): string {
  return value
    .toLowerCase()
    .replace(/^(г\.|город|п\.|пос\.|посёлок|поселок|с\.|село|д\.|деревня|рп|пгт)\s+/i, "")
    .split("(")[0]
    .trim();
}

/**
 * Разбор ответа Геокодера: берём российские совпадения и заполняем регион,
 * только если все они в одном регионе. «Савино» есть в разных областях,
 * и угадывать там нельзя - лучше оставить поле пустым.
 * cityHint - город из строки адреса: отсекает чужие совпадения по улице.
 */
export function parseYandexGeoObject(
  data: unknown,
  cityHint = "",
): YandexGeocodeResult | null {
  if (typeof data !== "object" || data === null) return null;
  const members =
    (data as YandexGeocoderResponse).response?.GeoObjectCollection?.featureMember ?? [];
  const objects = members
    .map((member) => parseGeoObject(member.GeoObject))
    .filter(
      (object): object is Omit<YandexGeocodeResult, "regionOptions"> & { country: string } =>
        object !== null,
    );
  if (objects.length === 0) return null;

  // Чужие страны отсекаем: короткий адрес может найтись за границей
  const inRussia = objects.filter((object) => object.country === "Россия");
  const candidates = inRussia.length > 0 ? inRussia : objects;
  // Если подсказка города совпала - оставляем только её, иначе все совпадения
  const hint = normalizeCity(cityHint);
  const byCity = hint
    ? candidates.filter((object) => normalizeCity(object.city).startsWith(hint))
    : [];
  const matches = byCity.length > 0 ? byCity : candidates;

  const best = matches[0];
  const regions = new Set(matches.map((object) => object.region).filter(Boolean));
  const regionList = [...regions];
  const uniqueRegion = regionList.length === 1;

  return {
    lat: best.lat,
    lon: best.lon,
    precision: best.precision,
    // При неоднозначности не подставляем ничего: пусть оператор выберет сам
    region: uniqueRegion ? best.region : "",
    city: uniqueRegion ? best.city : "",
    street: best.street,
    house: best.house,
    postalCode: uniqueRegion ? best.postalCode : "",
    regionOptions: uniqueRegion ? [] : regionList.slice(0, 15),
  };
}

/** Геокодирует строку адреса. Бросает при сетевой/серверной ошибке. */
export async function geocodeYandexAddress(
  query: string,
  cityHint = "",
): Promise<YandexGeocodeResult | null> {
  const key = process.env.YANDEX_GEOCODER_API_KEY ?? "";
  if (!key) throw new Error("Нет YANDEX_GEOCODER_API_KEY");
  const secret = process.env.YANDEX_GEOCODER_SIGNING_SECRET ?? "";
  const path =
    `/v1/?apikey=${key}&geocode=${encodeURIComponent(query)}` +
    "&lang=ru_RU&format=json&results=50";
  const response = await fetch(
    `https://geocode-maps.yandex.ru${secret ? signYandexPath(path, secret) : path}`,
  );
  if (!response.ok) throw new Error(`Яндекс Геокодер ответил ${response.status}`);
  return parseYandexGeoObject(await response.json(), cityHint);
}
