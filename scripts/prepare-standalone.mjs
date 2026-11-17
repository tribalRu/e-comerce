// Кроссплатформенная замена `cp -r` из старого build-скрипта.
// Next.js standalone не копирует public и .next/static сам — делаем это здесь.
import { access, cp } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const nextDir = path.join(root, ".next");
const standalone = path.join(nextDir, "standalone");

async function mustExist(target, hint) {
  try {
    await access(target);
  } catch {
    console.error(`prepare-standalone: не найдено ${target}. ${hint}`);
    process.exit(1);
  }
}

await mustExist(standalone, "Сначала выполните next build с output: \"standalone\".");
await mustExist(path.join(nextDir, "static"), "Сборка не создала .next/static.");
await mustExist(path.join(root, "public"), "В проекте нет каталога public.");

await cp(path.join(nextDir, "static"), path.join(standalone, ".next", "static"), {
  recursive: true,
});
await cp(path.join(root, "public"), path.join(standalone, "public"), { recursive: true });

console.log("standalone: .next/static и public скопированы");
