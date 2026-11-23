// Запуск Python-тестов сервиса YouLoveIt из корня монорепо.
// Путь к интерпретатору определяется кроссплатформенно (Windows — Scripts/python.exe).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

// Скрипт лежит в <root>/scripts/python-tests.mjs — корнем монорепо является
// отец директории scripts.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const venv = path.join(root, "services", "youloveit-scraper", ".venv");
const python =
  process.platform === "win32"
    ? path.join(venv, "Scripts", "python.exe")
    : path.join(venv, "bin", "python");

if (!fs.existsSync(python)) {
  console.error(`python-tests: интерпретатор не найден: ${python}`);
  console.error("Установите venv: cd services/youloveit-scraper && python -m venv .venv");
  process.exit(1);
}

const result = spawnSync(python, ["-m", "pytest", "services/youloveit-scraper/tests", "-q"], {
  cwd: root,
  stdio: "inherit",
});

process.exit(result.status ?? 1);
