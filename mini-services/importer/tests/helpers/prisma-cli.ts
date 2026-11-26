import { createRequire } from "node:module";
import path from "node:path";

/**
 * Путь к CLI Prisma — независимо от раскладки `node_modules`.
 *
 * Пакет `prisma` может лежать в `node_modules` импортёра (изолированная
 * раскладка Bun с junction'ами) или в корне монорепо (раскладка hoisted) —
 * ищем его через Node-резолвер, который поднимается вверх по дереву.
 */
export function resolvePrismaCli(importerRoot: string): string {
  const requireFromImporter = createRequire(path.join(importerRoot, "package.json"));
  return requireFromImporter.resolve("prisma/build/index.js");
}
