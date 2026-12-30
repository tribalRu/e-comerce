// Запуск Python-тестов сервисов из корня монорепо.
// У каждого сервиса свой venv: путь к интерпретатору определяется
// кроссплатформенно (Windows — Scripts/python.exe, Linux — bin/python).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

// Скрипт лежит в <root>/scripts/python-tests.mjs — корнем монорепо является
// отец директории scripts.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const services = [
  { name: "youloveit-scraper", tests: "tests" },
  { name: "voice-to-text", tests: "tests" },
];

let failed = false;

for (const service of services) {
  const dir = path.join(root, "services", service.name);
  const python =
    process.platform === "win32"
      ? path.join(dir, ".venv", "Scripts", "python.exe")
      : path.join(dir, ".venv", "bin", "python");

  if (!fs.existsSync(python)) {
    console.error(`python-tests: интерпретатор не найден: ${python}`);
    console.error(
      `Установите venv: cd services/${service.name} && python -m venv .venv && .venv/bin/pip install -r requirements-dev.txt`,
    );
    process.exit(1);
  }

  console.log(`python-tests: ${service.name}`);
  const result = spawnSync(python, ["-m", "pytest", service.tests, "-q"], {
    cwd: dir,
    stdio: "inherit",
  });
  if (result.status !== 0) failed = true;
}

process.exit(failed ? 1 : 0);
