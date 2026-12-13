// Импорт пунктов выдачи Ozon из официальной XLSX-выгрузки.
//
//   bun scripts/import-ozon-points.ts "<путь к active_points.xlsx>"
//   bun scripts/import-ozon-points.ts "<файл>" --retry-failed
//   bun scripts/import-ozon-points.ts "<файл>" --limit=20
//
// Адреса в выгрузке без координат: геокодим через OSM Nominatim
// (1 запрос/сек по правилам публичного сервиса) и кэшируем в OzonPoint.
// Повторный запуск продолжает с места остановки и пропускает уже найденные
// адреса; --retry-failed заново пробует не найденные.

import { PrismaClient } from "@prisma/client";
import * as XLSX from "xlsx";

const db = new PrismaClient();
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
// Политика Nominatim: представиться и не превышать 1 запрос/сек
const USER_AGENT = "Zetashop-PVZ-Import/1.0 (mail@notification.zetashop.top)";
const DELAY_MS = 1100;

interface SheetRow {
  type: string;
  region: string;
  city: string;
  address: string;
  technicalName: string;
  hours: string;
}

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith("--"));
const retryFailed = args.includes("--retry-failed");
const limitArg = args.find((arg) => arg.startsWith("--limit="));
const limit = limitArg
  ? Number.parseInt(limitArg.split("=")[1] ?? "", 10)
  : Number.POSITIVE_INFINITY;

if (!file) {
  console.error('Укажите путь к XLSX: bun scripts/import-ozon-points.ts "<файл.xlsx>"');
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

async function geocode(query: string): Promise<{ lat: number; lon: number } | null> {
  const url = `${NOMINATIM_URL}?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`;
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) throw new Error(`Nominatim ответил ${response.status}`);
  const data = (await response.json()) as { lat?: string; lon?: string }[];
  const first = data[0];
  const lat = Number(first?.lat);
  const lon = Number(first?.lon);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<void> {
  const rows = readRows(file as string);
  console.log(`Точек в файле: ${rows.length}`);

  let done = 0;
  let imported = 0;
  let approximate = 0;
  let skipped = 0;
  let notFound = 0;
  let errors = 0;

  for (const row of rows) {
    if (done >= limit) break;
    done += 1;

    const existing = await db.ozonPoint.findUnique({
      where: { technicalName: row.technicalName },
    });
    // Адрес не менялся и координаты уже есть (или попытка была) - пропускаем
    if (
      existing &&
      existing.address === row.address &&
      (existing.lat !== null || (existing.geocodeFailed && !retryFailed))
    ) {
      skipped += 1;
      continue;
    }

    let point: { lat: number; lon: number } | null = null;
    let approx = false;
    let failedByNetwork = false;
    const queries = geocodeQueries(row);
    for (const [index, query] of queries.entries()) {
      if (index > 0) await sleep(DELAY_MS);
      try {
        point = await geocode(query);
      } catch (error) {
        // Сеть/лимит: не помечаем адрес как «не найден», повторим в следующий раз
        failedByNetwork = true;
        console.warn(
          `  ${row.technicalName}: ${error instanceof Error ? error.message : "ошибка геокодера"}`,
        );
        break;
      }
      if (point) break;
    }
    // Точного дома нет в OSM - показываем точку по центру города с пометкой
    if (!point && !failedByNetwork) {
      await sleep(DELAY_MS);
      try {
        point = await geocode(`${row.city || row.region}, Россия`);
        approx = point !== null;
      } catch {
        failedByNetwork = true;
      }
    }
    if (failedByNetwork && !point) {
      errors += 1;
      continue;
    }

    await db.ozonPoint.upsert({
      where: { technicalName: row.technicalName },
      create: {
        ...row,
        lat: point?.lat ?? null,
        lon: point?.lon ?? null,
        approx,
        geocodeFailed: point === null,
      },
      update: {
        ...row,
        lat: point?.lat ?? null,
        lon: point?.lon ?? null,
        approx,
        geocodeFailed: point === null,
      },
    });
    if (point) {
      imported += 1;
      if (approx) approximate += 1;
    } else notFound += 1;

    if (done % 25 === 0) {
      console.log(
        `  ${done}/${rows.length}: сохранено ${imported} (примерно ${approximate}), не найдено ${notFound}, пропущено ${skipped}, ошибок ${errors}`,
      );
    }
    await sleep(DELAY_MS);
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
