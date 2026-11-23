// Конфигурация тестов импортёра: проекты unit и integration.
//
// unit — самодостаточные проверки отдельных модулей (mock-сервер,
// фейковые диспетчеры, фикстуры; временные БД и Redis-префикс
// catalog-test-<pid>).
//
// integration — сейчас пустой проект: отправные точки для проверок
// воркера импорта вместе с реальными BullMQ-очередями.
//
// setupFiles — изоляция окружения (временные БД, запрет исходящих
// походов вне 127.0.0.1, настройки env) — перед импортами модулей.

import path from "node:path";
import { defineConfig } from "vitest/config";

const importerRoot = process.cwd();

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@\/(.+)$/,
        replacement: path.join(importerRoot, "src") + "/$1",
      },
      {
        find: /^@$/,
        replacement: path.join(importerRoot, "src"),
      },
    ],
  },
  test: {
    alias: {
      "@": path.join(importerRoot, "src"),
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      reportsDirectory: "coverage",
      include: ["src/**/*.ts"],
      // Мягкие цели: в отчёте — фактические числа.
      thresholds: {
        lines: 40,
        branches: 40,
        functions: 40,
        statements: 40,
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
