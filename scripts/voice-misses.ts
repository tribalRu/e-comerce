// Отчёт по голосовым поискам без результатов + пополнение словаря хотвордов.
//
//   bun run voice:misses                          # journalctl catalog-site за 7 дней
//   bun run voice:misses --days 14                # другой период
//   bun run voice:misses --append                 # дописать подходящие промахи в context-extra.txt
//   bun run voice:misses --out /var/lib/catalog/voice-misses.txt
//   bun run voice:misses --file dump.log          # оффлайн: строки из файла вместо journalctl
//
// Промахи — голосовые запросы с нулём найденных товаров (лог пишет /api/products).
// Фразы длиной 3–60 символов и до 6 слов дописываются в
// services/voice-to-text/context-extra.txt (не более 20 за запуск, без дублей);
// оттуда их подмешивает voice:context, а catalog-voice-reload.path перезапускает
// сайдкар при изменении context-phrases.txt. На сервере voice:context сразу после
// --append запускает ExecStartPost юнита catalog-voice-misses.service.
// Запускается еженедельно catalog-voice-misses.timer
// (см. docs/production-deploy.md).

import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  collectVoiceSearches,
  formatVoiceMissesReport,
  isVoiceMissCandidate,
  summarizeVoiceMisses,
} from "../src/lib/voice-misses";

const MAX_APPEND_PER_RUN = 20;
const EXTRA_HEADER = [
  "# Хотворды голосового поиска: ручные и авто-добавленные (bun run voice:misses --append).",
  "# Этот файл voice:context не перезаписывает; строки с # игнорируются.",
];

function argValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function readJournal(unit: string, days: number): string[] {
  try {
    const output = execFileSync(
      "journalctl",
      ["-u", unit, "--since", `${days} days ago`, "--no-pager", "-o", "cat", "-g", "\\[voice-search\\]"],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    return output.split(/\r?\n/);
  } catch (error) {
    // journalctl возвращает 1, когда совпадений нет
    const status =
      typeof error === "object" && error !== null && "status" in error
        ? (error as { status?: number }).status
        : undefined;
    if (status === 1) return [];
    throw error;
  }
}

function readPhrases(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

async function readFileOrEmpty(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return "";
  }
}

async function appendMisses(
  queries: string[],
  extraPath: string,
  contextPath: string,
): Promise<string[]> {
  const known = new Set<string>();
  for (const source of [contextPath, extraPath]) {
    const text = await readFileOrEmpty(source);
    for (const phrase of readPhrases(text)) known.add(phrase.toLowerCase());
  }
  const toAdd: string[] = [];
  for (const query of queries) {
    if (toAdd.length >= MAX_APPEND_PER_RUN) break;
    if (!isVoiceMissCandidate(query)) continue;
    const key = query.toLowerCase();
    if (known.has(key)) continue;
    known.add(key);
    toAdd.push(query);
  }
  if (toAdd.length === 0) return [];

  const existing = await readFileOrEmpty(extraPath);
  const base =
    existing.trim() === ""
      ? `${EXTRA_HEADER.join("\n")}\n`
      : existing.endsWith("\n")
        ? existing
        : `${existing}\n`;
  await writeFile(extraPath, `${base}${toAdd.join("\n")}\n`, "utf8");
  return toAdd;
}

async function main() {
  const args = process.argv.slice(2);
  const days = Number(argValue(args, "--days") ?? 7);
  const unit = argValue(args, "--unit") ?? "catalog-site";
  const top = Number(argValue(args, "--top") ?? 50);
  const file = argValue(args, "--file");
  const outPath = argValue(args, "--out");
  const append = args.includes("--append");
  const extraPath = path.resolve(
    argValue(args, "--extra") ?? "services/voice-to-text/context-extra.txt",
  );
  const contextPath = path.resolve(
    argValue(args, "--context") ?? "services/voice-to-text/context-phrases.txt",
  );

  if (!Number.isFinite(days) || days <= 0) {
    console.error("--days: ожидается положительное число");
    process.exit(2);
  }
  if (!Number.isFinite(top) || top < 0) {
    console.error("--top: ожидается неотрицательное число");
    process.exit(2);
  }

  const lines = file ? (await readFile(file, "utf8")).split(/\r?\n/) : readJournal(unit, days);
  const summary = summarizeVoiceMisses(collectVoiceSearches(lines), { top });

  const appended = append
    ? await appendMisses(
        summary.misses.map((item) => item.query),
        extraPath,
        contextPath,
      )
    : [];

  const report = formatVoiceMissesReport(summary, { days, appended });
  if (outPath) {
    const resolved = path.resolve(outPath);
    await mkdir(path.dirname(resolved), { recursive: true });
    await writeFile(resolved, report, "utf8");
    console.log(`Отчёт записан: ${resolved}`);
  }
  console.log(report);
  if (appended.length > 0) {
    console.log("Словарь пополнен; catalog-voice перезапустится сам (catalog-voice-reload.path).");
  }
}

await main();
