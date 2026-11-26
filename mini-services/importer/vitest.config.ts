// Конфигурация тестов импортёра: проекты unit и integration.
//
// unit — самодостаточные проверки отдельных модулей (mock-сервер,
// фейковые диспетчеры, фикстуры; временные БД и Redis-префикс
// catalog-test-<pid>).
//
// integration — сквозные проверки воркера импорта с настоящими BullMQ-очередями,
// фейковым сайтом (подписанный внутренний API) и временными БД.
//
// setupFiles — изоляция окружения (временные БД, запрет исходящих
// походов вне 127.0.0.1, настройки env) — перед импортами модулей.
//
// resolve.alias — поддержка путей "@/..." из tsconfig в тестах.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const importerRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path.join(importerRoot, "src"),
    },
  },
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      reportsDirectory: "coverage",
      include: ["src/**/*.ts"],
      // Сгенерированный Prisma-клиент не покрывается тестами и не парсится
      // v8-инструментатором — исключаем его и *.d.ts из отчёта.
      exclude: ["src/generated/**", "**/*.d.ts"],
      // Пороги — soft (warning, не блокируют CI): целевые числа по областям
      // из техзадания 8a; фактические цифры — в таблице в docs/steps/stage-8-testing.md.
      thresholds: {
        default: "warn",
        lines: 40,
        branches: 40,
        functions: 40,
        statements: 40,
        "lib/validation/import.ts": { lines: 95, branches: 95 },
        "lib/sources/index.ts": { lines: 95, branches: 95 },
        "lib/internal-auth.ts": { lines: 95, branches: 95 },
        "lib/scrapers/http.ts": { lines: 85, branches: 85 },
        "lib/scrapers/normalize.ts": { lines: 85, branches: 85 },
        "lib/scrapers/firecrawl.ts": { lines: 85, branches: 85 },
        "lib/scrapers/mattel.ts": { lines: 85, branches: 85 },
        "lib/scrapers/crawlbase.ts": { lines: 85, branches: 85 },
        "lib/scrapers/amazon.ts": { lines: 85, branches: 85 },
        "lib/scrapers/walmart.ts": { lines: 85, branches: 85 },
        "lib/scrapers/target.ts": { lines: 85, branches: 85 },
        "lib/scrapers/html-product.ts": { lines: 85, branches: 85 },
        "lib/scrapers/extractor.ts": { lines: 85, branches: 85 },
        "lib/scrapers/youloveit.ts": { lines: 85, branches: 85 },
        "lib/scrapers/stub.ts": { lines: 85, branches: 85 },
        "lib/scrapers/raw-response.ts": { lines: 85, branches: 85 },
        "lib/images/downloader.ts": { lines: 85, branches: 85 },
        "lib/images/converter.ts": { lines: 85, branches: 85 },
        "lib/images/index.ts": { lines: 85, branches: 85 },
        "lib/siteApi.ts": { lines: 85, branches: 85 },
        "lib/storage/local.ts": { lines: 85, branches: 85 },
        "lib/storage/s3.ts": { lines: 85, branches: 85 },
        "lib/storage/index.ts": { lines: 85, branches: 85 },
        "lib/env.ts": { lines: 85 },
        "worker/processor.ts": { lines: 90, branches: 75 },
        "worker/shutdown.ts": { lines: 95, branches: 95 },
      },
    },
    projects: [
      {
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          setupFiles: ["tests/setup.ts"],
          testTimeout: 30_000,
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          setupFiles: ["tests/integration/setup.ts"],
          testTimeout: 120_000,
        },
      },
    ],
  },
});
