import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(process.cwd(), "./src") },
  },
  test: {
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
