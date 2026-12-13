// Сторожевой импорт выгрузок Ozon: кладёте XLSX в каталог - он обрабатывает
// файлы по очереди и удаляет каждый после успешного импорта.
//
//   bun scripts/watch-ozon-points.ts [каталог] [аргументы импорта]
//
// Каталог по умолчанию: data/ozon-points/incoming (создаётся сам).
// Остальные аргументы передаются scripts/import-ozon-points.ts,
// например --provider=yandex или --yandex-budget=900.
// --yandex-upgrade: после OSM-импорта уточнить приблизительные точки
// Геокодером (в пределах дневной квоты).
//
// Остановка - Ctrl+C. Файл, который не удалось обработать, остаётся в каталоге
// и повторяется, когда его содержимое изменится (или после перезапуска).

import { spawn } from "node:child_process";
import { mkdir, readdir, stat, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const dirArg = args.find((arg) => !arg.startsWith("--"));
const importArgs = args.filter((arg) => arg !== dirArg);
const yandexUpgrade = importArgs.includes("--yandex-upgrade");
const cleanArgs = importArgs.filter((arg) => arg !== "--yandex-upgrade");
const dir = resolve(dirArg ?? "data/ozon-points/incoming");

const POLL_MS = 10_000;
// Файл считается готовым, если размер не менялся столько времени (идёт копирование)
const SETTLE_MS = 5_000;

await mkdir(dir, { recursive: true });
console.log(`Слежу за ${dir} (Ctrl+C - выход)`);

const seen = new Map<string, { size: number; since: number }>();
// Файл, на котором импорт упал: не повторяем, пока файл не перезапишут
const failed = new Map<string, number>();
let busy = false;

function run(command: string[]): Promise<number> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command[0], command.slice(1), {
      stdio: "inherit",
      env: process.env,
    });
    child.on("error", rejectRun);
    child.on("close", (code) => resolveRun(code ?? 1));
  });
}

async function scan(): Promise<void> {
  if (busy) return;
  const files = (await readdir(dir))
    .filter((name) => name.toLowerCase().endsWith(".xlsx"))
    .sort();

  for (const file of files) {
    const path = join(dir, file);
    const info = await stat(path);
    if (failed.get(file) === info.mtimeMs) continue;

    const previous = seen.get(file);
    if (!previous || previous.size !== info.size) {
      seen.set(file, { size: info.size, since: Date.now() });
      continue;
    }
    if (Date.now() - previous.since < SETTLE_MS) continue;

    busy = true;
    try {
      console.log(`\n[${new Date().toISOString()}] Импорт ${file}`);
      let code = await run(["bun", "scripts/import-ozon-points.ts", path, ...cleanArgs]);
      if (code === 0 && yandexUpgrade) {
        console.log(`[${new Date().toISOString()}] Уточнение неточных точек через Яндекс Геокодер`);
        code = await run([
          "bun",
          "scripts/import-ozon-points.ts",
          path,
          "--provider=yandex",
          "--upgrade-only",
          "--retry-approx",
          "--retry-failed",
        ]);
      }
      if (code === 0) {
        await unlink(path);
        seen.delete(file);
        console.log(`[${new Date().toISOString()}] Готово, файл удалён: ${file}`);
      } else {
        failed.set(file, info.mtimeMs);
        console.error(
          `[${new Date().toISOString()}] Ошибка импорта ${file} (код ${code}) - файл оставлен`,
        );
      }
    } finally {
      busy = false;
    }
    // Остальные файлы - на следующем тике
    return;
  }
}

await scan();
setInterval(() => {
  void scan().catch((error) => console.error(error));
}, POLL_MS);
