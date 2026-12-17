// Статус импорта ПВЗ Ozon: что уже в БД и сколько осталось по файлам очереди.
//
//   bun scripts/ozon-points-status.ts [каталог]
//
// Каталог по умолчанию - data/ozon-points/incoming (тот же, что у сторожа
// watch-ozon-points.ts). Пока импорт идёт, строки в БД прибавляются постепенно,
// поэтому счётчики показывают текущий прогресс.

import { PrismaClient } from "@prisma/client";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { readOzonRows } from "./lib/ozon-xlsx";

const db = new PrismaClient();
const dir = resolve(process.argv[2] ?? "data/ozon-points/incoming");

const total = await db.ozonPoint.count();
const withCoords = await db.ozonPoint.count({ where: { lat: { not: null } } });
const approx = await db.ozonPoint.count({ where: { approx: true } });
const failed = await db.ozonPoint.count({ where: { geocodeFailed: true } });
const last = await db.ozonPoint.findFirst({
  orderBy: { updatedAt: "desc" },
  select: { technicalName: true, city: true, updatedAt: true },
});

console.log(
  `БД: ${total} точек (с координатами ${withCoords}, из них примерно ${approx}; без координат ${failed})`,
);
if (last) {
  console.log(
    `Последняя обновлённая: ${last.technicalName} (${last.city || "город не указан"}) в ${last.updatedAt.toLocaleString("ru-RU")}`,
  );
}

let files: string[] = [];
try {
  files = (await readdir(dir))
    .filter((name) => name.toLowerCase().endsWith(".xlsx"))
    .sort();
} catch {
  files = [];
}

if (files.length === 0) {
  console.log(`Очередь пуста: ${dir}`);
} else {
  // Все имена и координаты одним запросом: файлы бывают на десятки тысяч строк
  const rowsInDb = await db.ozonPoint.findMany({
    select: { technicalName: true, lat: true },
  });
  const known = new Map(rowsInDb.map((row) => [row.technicalName, row.lat !== null]));
  console.log(`В очереди ${files.length} файл(ов):`);
  for (const file of files) {
    try {
      const rows = readOzonRows(join(dir, file));
      const imported = rows.filter((row) => known.has(row.technicalName)).length;
      const geocoded = rows.filter((row) => known.get(row.technicalName) === true).length;
      console.log(`  ${file}: ${rows.length} строк, в БД ${imported}, с координатами ${geocoded}`);
    } catch (error) {
      console.log(
        `  ${file}: не читается (${error instanceof Error ? error.message : "ошибка"})`,
      );
    }
  }
}

await db.$disconnect();
