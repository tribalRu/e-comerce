// Перенос уже геокодированных точек Ozon между БД (dev -> production).
//
//   bun scripts/transfer-ozon-points.ts export ozon-points.json
//   bun scripts/transfer-ozon-points.ts import ozon-points.json
//
// Экспорт читает текущую БД (DATABASE_URL), импорт на сервере вставляет/
// обновляет точки по technicalName. Повторный импорт безопасен.
// Так не нужно заново ждать геокодинг: координаты уже посчитаны локально.

import { readFileSync, writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const [mode, file] = process.argv.slice(2);

if (!file || (mode !== "export" && mode !== "import")) {
  console.error("Использование: bun scripts/transfer-ozon-points.ts export|import <файл.json>");
  process.exit(1);
}

interface ExportedPoint {
  technicalName: string;
  type: string;
  region: string;
  city: string;
  address: string;
  hours: string;
  lat: number | null;
  lon: number | null;
  approx: boolean;
  geocodeFailed: boolean;
}

/** Проверка строки из JSON: чужие/битые данные не должны попасть в БД. */
function toPoint(value: unknown): ExportedPoint {
  if (typeof value !== "object" || value === null) throw new Error("Некорректная точка");
  const record = value as Record<string, unknown>;
  const text = (key: string): string =>
    typeof record[key] === "string" ? (record[key] as string) : "";
  const number = (key: string): number | null =>
    typeof record[key] === "number" && Number.isFinite(record[key]) ? (record[key] as number) : null;
  const technicalName = text("technicalName");
  const address = text("address");
  if (!technicalName || !address) throw new Error("Нет technicalName/address");
  return {
    technicalName,
    type: text("type"),
    region: text("region"),
    city: text("city"),
    address,
    hours: text("hours"),
    lat: number("lat"),
    lon: number("lon"),
    approx: record.approx === true,
    geocodeFailed: record.geocodeFailed === true,
  };
}

async function exportPoints(): Promise<void> {
  const rows = await db.ozonPoint.findMany({ orderBy: { technicalName: "asc" } });
  const points = rows.map(({ id: _id, updatedAt: _updatedAt, ...rest }) => rest);
  writeFileSync(file, JSON.stringify(points));
  console.log(`Экспортировано ${points.length} точек в ${file}`);
}

async function importPoints(): Promise<void> {
  const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(raw)) throw new Error("Ожидается JSON-массив точек");
  const points = raw.map(toPoint);
  let done = 0;
  // Батчами: одна транзакция на 500 upsert'ов не блокирует БД надолго
  for (let index = 0; index < points.length; index += 500) {
    const batch = points.slice(index, index + 500);
    await db.$transaction(
      batch.map((point) =>
        db.ozonPoint.upsert({
          where: { technicalName: point.technicalName },
          create: point,
          update: point,
        }),
      ),
    );
    done += batch.length;
    console.log(`${done}/${points.length}`);
  }
  console.log(`Импортировано ${done} точек`);
}

(mode === "export" ? exportPoints() : importPoints())
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
