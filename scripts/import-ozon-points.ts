// Импорт пунктов выдачи Ozon из официальной XLSX-выгрузки.
//
//   bun scripts/import-ozon-points.ts "<путь к active_points.xlsx>"
//   ... --provider=yandex      (по умолчанию osm)
//   ... --retry-failed         (повторить адреса, которые не нашлись)
//   ... --retry-approx         (повторить точки, поставленные по центру города)
//   ... --limit=20
//   ... --yandex-budget=900    (дневной лимит запросов Геокодера)
//
// Координаты кэшируются в OzonPoint: повторный запуск продолжает с места
// остановки. OSM Nominatim бесплатный (1 запрос/сек); Яндекс Геокодер точнее,
// но у бесплатного тарифа 1000 запросов в день, поэтому бюджет ограничен.

import { PrismaClient } from "@prisma/client";
import { createHmac } from "node:crypto";
import * as XLSX from "xlsx";

const db = new PrismaClient();
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
// Политика Nominatim: представиться и не превышать 1 запрос/сек
const USER_AGENT = "Zetashop-PVZ-Import/1.0 (mail@notification.zetashop.top)";
const NOMINATIM_DELAY_MS = 1100;
const YANDEX_DELAY_MS = 150;

interface SheetRow {
  type: string;
  region: string;
  city: string;
  address: string;
  technicalName: string;
  hours: string;
}

interface GeocodeResult {
  lat: number;
  lon: number;
  /** Только город/улица без дома: маркер ставится приблизительно */
  approx: boolean;
}

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith("--"));
const provider = args.includes("--provider=yandex") ? "yandex" : "osm";
const retryFailed = args.includes("--retry-failed");
const retryApprox = args.includes("--retry-approx");
// Только улучшать уже импортированные точки (для Геокодера с дневной квотой)
const upgradeOnly = args.includes("--upgrade-only");
const limitArg = args.find((arg) => arg.startsWith("--limit="));
const limit = limitArg
  ? Number.parseInt(limitArg.split("=")[1] ?? "", 10)
  : Number.POSITIVE_INFINITY;
const budgetArg = args.find((arg) => arg.startsWith("--yandex-budget="));
let yandexBudget = budgetArg ? Number.parseInt(budgetArg.split("=")[1] ?? "", 10) : 900;
const yandexKey = process.env.YANDEX_GEOCODER_API_KEY ?? "";
// Секрет подписи запросов (кабинет Яндекса): без него запросы не подписываются
const yandexSecret = process.env.YANDEX_GEOCODER_SIGNING_SECRET ?? "";

if (!file) {
  console.error('Укажите путь к XLSX: bun scripts/import-ozon-points.ts "<файл.xlsx>"');
  process.exit(1);
}
if (provider === "yandex" && !yandexKey) {
  console.error("Нет YANDEX_GEOCODER_API_KEY в окружении (.env)");
  process.exit(1);
}

/** Строки ПВЗ с первого листа: заголовок ищется по «Адрес пункта». */
function readRows(path: string): SheetRow[] {
  const workbook = XLSX.readFile(path);
  const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ""];
  if (!sheet) throw new Error("В файле нет листов");
  const table = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
  const headerIndex = table.findIndex((row) => row.includes("Адрес пункта"));
  if (headerIndex < 0) throw new Error("Не найдена строка заголовков «Адрес пункта»");
  const header = table[headerIndex].map((cell) => String(cell));
  const value = (row: unknown[], name: string): string => {
    const index = header.indexOf(name);
    return index >= 0 ? String(row[index] ?? "").trim() : "";
  };
  return table.slice(headerIndex + 1).flatMap((row) => {
    const address = value(row, "Адрес пункта");
    const technicalName = value(row, "Техническое название");
    if (!address || !technicalName) return [];
    return [
      {
        type: value(row, "Тип точки"),
        region: value(row, "Регион"),
        city: value(row, "Город"),
        address,
        technicalName,
        hours: value(row, "Время приёмки"),
      },
    ];
  });
}

function normalize(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function geocodeQueries(row: SheetRow): string[] {
  // В адресе иногда уже есть «Россия ...»: убираем, чтобы не дублировать
  const address = normalize(row.address).replace(/^Россия[\s,]*/i, "");
  // Чем точнее известен контекст, тем меньше шансов на неоднозначность
  return [
    [address, row.region, "Россия"],
    [address, row.city, "Россия"],
    [row.city, address, "Россия"],
  ]
    .map((parts) => parts.filter(Boolean).join(", "))
    .filter((query, index, all) => query && all.indexOf(query) === index);
}

async function geocodeNominatim(query: string): Promise<GeocodeResult | null> {
  const url = `${NOMINATIM_URL}?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`;
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) throw new Error(`Nominatim ответил ${response.status}`);
  const data = (await response.json()) as { lat?: string; lon?: string }[];
  const first = data[0];
  const lat = Number(first?.lat);
  const lon = Number(first?.lon);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, approx: false } : null;
}

// Подпись запроса к Геокодеру (алгоритм из документации Яндекс Карт):
// base64url(HMAC_SHA256(HMAC_SHA256(secret, timestamp), pathAndQuery)).
// Секрет в кабинете выдаётся в base64url и здесь декодируется.
function signYandexPath(path: string, secret: string): string {
  const key = Buffer.from(secret, "base64url");
  // Время округляется до часа: подпись живёт час (до трёх по факту)
  const timestamp = `${new Date().toISOString().slice(0, 13)}:00:00Z`;
  const temporal = createHmac("sha256", key).update(timestamp).digest();
  const signature = createHmac("sha256", temporal).update(path).digest("base64url");
  return `${path}&signature=${signature}`;
}

async function geocodeYandex(query: string): Promise<GeocodeResult | null> {
  const path =
    `/v1/?apikey=${yandexKey}&geocode=${encodeURIComponent(query)}` +
    "&lang=ru_RU&format=json&results=1";
  const response = await fetch(
    `https://geocode-maps.yandex.ru${yandexSecret ? signYandexPath(path, yandexSecret) : path}`,
  );
  if (!response.ok) throw new Error(`Яндекс Геокодер ответил ${response.status}`);
  const data = (await response.json()) as {
    response?: {
      GeoObjectCollection?: {
        featureMember?: {
          GeoObject?: {
            Point?: { pos?: string };
            metaDataProperty?: { GeocoderMetaData?: { precision?: string } };
          };
        }[];
      };
    };
  };
  const object = data.response?.GeoObjectCollection?.featureMember?.[0]?.GeoObject;
  const [lonRaw, latRaw] = (object?.Point?.pos ?? "").split(" ");
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const precision = object?.metaDataProperty?.GeocoderMetaData?.precision ?? "";
  // street/other - это улица или населённый пункт, а не дом
  return { lat, lon, approx: precision === "street" || precision === "other" };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<void> {
  const rows = readRows(file as string);
  console.log(`Точек в файле: ${rows.length}, провайдер: ${provider}`);

  let done = 0;
  let imported = 0;
  let approximate = 0;
  let skipped = 0;
  let notFound = 0;
  let errors = 0;

  for (const row of rows) {
    if (done >= limit) break;
    if (provider === "yandex" && yandexBudget <= 0) {
      console.log("Дневной лимит Геокодера исчерпан — продолжите завтра тем же файлом.");
      break;
    }
    done += 1;

    const existing = await db.ozonPoint.findUnique({
      where: { technicalName: row.technicalName },
    });
    if (upgradeOnly && !existing) {
      skipped += 1;
      continue;
    }
    // Адрес не менялся, координаты точные - пропускаем
    if (existing && existing.address === row.address) {
      const exact = existing.lat !== null && !existing.approx;
      const approx = existing.lat !== null && existing.approx;
      const failed = existing.geocodeFailed;
      if (exact) {
        skipped += 1;
        continue;
      }
      // Неточные и ненайденные повторяем только по явному запросу
      // (или при смене провайдера на более точный Яндекс)
      const retry = provider === "yandex" || retryFailed || retryApprox;
      if ((approx || failed) && !retry) {
        skipped += 1;
        continue;
      }
    }

    let result: GeocodeResult | null = null;
    let requestError = false;

    if (provider === "yandex") {
      yandexBudget -= 1;
      try {
        result = await geocodeYandex(
          [row.address, row.city, row.region].filter(Boolean).join(", "),
        );
      } catch (error) {
        requestError = true;
        console.warn(
          `  ${row.technicalName}: ${error instanceof Error ? error.message : "ошибка Геокодера"}`,
        );
      }
      await sleep(YANDEX_DELAY_MS);
    } else {
      for (const [index, query] of geocodeQueries(row).entries()) {
        if (index > 0) await sleep(NOMINATIM_DELAY_MS);
        try {
          result = await geocodeNominatim(query);
        } catch (error) {
          requestError = true;
          console.warn(
            `  ${row.technicalName}: ${error instanceof Error ? error.message : "ошибка геокодера"}`,
          );
          break;
        }
        if (result) break;
      }
      // Точного дома нет в OSM - показываем точку по центру города с пометкой
      if (!result && !requestError) {
        await sleep(NOMINATIM_DELAY_MS);
        try {
          result = await geocodeNominatim(`${row.city || row.region}, Россия`);
          if (result) result = { ...result, approx: true };
        } catch {
          requestError = true;
        }
      }
      await sleep(NOMINATIM_DELAY_MS);
    }

    // Сеть/лимит: не помечаем адрес как «не найден», повторим в следующий раз
    if (requestError && !result) {
      errors += 1;
      continue;
    }

    await db.ozonPoint.upsert({
      where: { technicalName: row.technicalName },
      create: {
        ...row,
        lat: result?.lat ?? null,
        lon: result?.lon ?? null,
        approx: result?.approx ?? false,
        geocodeFailed: result === null,
      },
      update: {
        ...row,
        lat: result?.lat ?? null,
        lon: result?.lon ?? null,
        approx: result?.approx ?? false,
        geocodeFailed: result === null,
      },
    });
    if (result) {
      imported += 1;
      if (result.approx) approximate += 1;
    } else notFound += 1;

    if (done % 25 === 0) {
      console.log(
        `  ${done}/${rows.length}: сохранено ${imported} (примерно ${approximate}), не найдено ${notFound}, пропущено ${skipped}, ошибок ${errors}` +
          (provider === "yandex" ? `, осталось запросов ${yandexBudget}` : ""),
      );
    }
  }

  console.log(
    `Готово: сохранено ${imported} (примерно ${approximate}), не найдено ${notFound}, пропущено ${skipped}, ошибок ${errors}`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
