// Хотворды для голосового поиска (tinyasr): бренды, линейки, персонажи и
// категории каталога + базовые термины. Пишет файл, который читает сайдкар
// services/voice-to-text при старте (VOICE_CONTEXT_FILE, по умолчанию
// services/voice-to-text/context-phrases.txt).
//
//   bun run voice:context              # сгенерировать файл из БД сайта
//   bun run voice:context -- --dry-run # только показать список
//   bun run voice:context -- --out <файл>
//
// После обновления на сервере перезапустите сайдкар:
//   sudo systemctl restart catalog-voice

import { PrismaClient } from "@prisma/client";
import { writeFile } from "node:fs/promises";
import path from "node:path";

/** Базовые термины: всегда в начале списка (даже если каталог пуст). */
const BASE_PHRASES = [
  "Кукла Барби",
  "Monster High",
  "Монстер Хай",
  "Defa Lucy",
  "Дефа Люси",
  "Bratz",
  "Братц",
  "кукла",
  "кукольная одежда",
  "аксессуары",
  "набор",
  "домик",
  "коляска",
  "коллекционная кукла",
];

/** Максимум фраз (как CONTEXT_FILE_MAX_PHRASES в voice_service.py). */
const MAX_PHRASES = 150;

/** Поля-справочники характеристик, значения которых — имена/линейки/персонажи. */
const SPEC_FIELDS = ["productLine", "character", "characterGroup", "license", "series", "theme"];

const LENGTH_MIN = 2;
const LENGTH_MAX = 40;

function cleanTerm(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const outArgIndex = args.indexOf("--out");
  const outPath = path.resolve(
    outArgIndex >= 0 && args[outArgIndex + 1]
      ? args[outArgIndex + 1]
      : "services/voice-to-text/context-phrases.txt",
  );

  const db = new PrismaClient();
  // Ключ — в нижнем регистре (без учёта регистра), значение — вес и как писать.
  const weights = new Map<string, number>();
  const display = new Map<string, string>();

  const add = (value: string | null | undefined, weight: number) => {
    const term = cleanTerm(value);
    if (term.length < LENGTH_MIN || term.length > LENGTH_MAX) return;
    const key = term.toLowerCase();
    weights.set(key, (weights.get(key) ?? 0) + weight);
    if (!display.has(key)) display.set(key, term);
  };

  try {
    const products = await db.product.findMany({
      where: { status: "published" },
      select: { brand: true, brandOriginal: true, lineOriginal: true, characterOriginal: true },
    });
    for (const product of products) {
      add(product.brand, 3);
      add(product.brandOriginal, 3);
      add(product.lineOriginal, 3);
      add(product.characterOriginal, 2);
    }

    const options = await db.specOption.findMany({
      where: { field: { in: SPEC_FIELDS } },
      select: { field: true, value: true },
    });
    for (const option of options) {
      add(option.value, option.field === "productLine" ? 4 : 2);
    }

    const categories = await db.category.findMany({ select: { name: true } });
    for (const category of categories) add(category.name, 1);

    const collections = await db.collection.findMany({ select: { name: true } });
    for (const collection of collections) add(collection.name, 2);
  } finally {
    await db.$disconnect();
  }

  const ranked = [...weights.entries()]
    .sort(
      (a, b) =>
        b[1] - a[1] ||
        (display.get(a[0]) ?? "").localeCompare(display.get(b[0]) ?? "", "ru"),
    )
    .map(([key]) => display.get(key) as string);

  const phrases: string[] = [];
  const used = new Set<string>();
  const push = (term: string) => {
    const key = term.toLowerCase();
    if (used.has(key) || phrases.length >= MAX_PHRASES) return;
    used.add(key);
    phrases.push(term);
  };
  for (const term of BASE_PHRASES) push(term);
  for (const term of ranked) push(term);

  if (dryRun) {
    console.log(phrases.join("\n"));
    console.log(`\n# всего: ${phrases.length}`);
    return;
  }

  const header = [
    "# Хотворды голосового поиска (tinyasr).",
    "# Сгенерировано: bun run voice:context — правки вручную перезапишутся.",
    "# Одна фраза на строку; строки с # игнорируются.",
    "# После обновления перезапустите сайдкар: systemctl restart catalog-voice",
    "",
  ];
  await writeFile(outPath, `${[...header, ...phrases].join("\n")}\n`, "utf8");
  console.log(`Сохранено фраз: ${phrases.length} → ${outPath}`);
  console.log("Не забудьте перезапустить сайдкар: systemctl restart catalog-voice");
}

await main();
