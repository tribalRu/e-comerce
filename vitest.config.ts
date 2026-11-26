import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(process.cwd(), "./src") },
  },
  test: {
    // Покрытие измеряется по импортному контуру сайта: внутренний API
    // каталога, прокси к импортеру, авторизация админа и фильтры видимости.
    // Остальной витринный код (React-компоненты, корзина, коллекции) тестами
    // этапа 8b не покрыт и в отчёт не включается.
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary"],
      reportsDirectory: "coverage",
      include: [
        "src/app/api/internal/**/*.ts",
        "src/app/api/importer/**/*.ts",
        "src/app/api/admin/**/*.ts",
        "src/app/api/products/**/*.ts",
        "src/lib/internal-auth.ts",
        "src/lib/importer-client.ts",
        "src/lib/public-storage.ts",
        "src/lib/product-filters.ts",
        "src/lib/admin-auth.ts",
      ],
      exclude: ["**/*.d.ts"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "site",
          root: process.cwd(),
          setupFiles: [path.resolve(process.cwd(), "tests/setup.ts")],
          include: ["tests/site/**/*.test.ts"],
          hookTimeout: 60_000,
          testTimeout: 60_000,
        },
      },
    ],
  },
});
