import fs from "node:fs";
import path from "node:path";

/**
 * Пути, независимые от того, откуда запущен процесс.
 *
 * Воркер могут стартовать из корня монорепо или из mini-services/importer,
 * а на production — из другого каталога. Корень ищется вверх по дереву:
 * это ближайший package.json с полем workspaces. Никаких захардкоженных
 * разделителей пути — только path.resolve/path.join.
 */

export function findRepoRoot(startDir: string = process.cwd()): string {
  let current = path.resolve(startDir);

  for (;;) {
    const packageJson = path.join(current, "package.json");
    if (fs.existsSync(packageJson)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(packageJson, "utf8")) as {
          workspaces?: unknown;
        };
        if (parsed.workspaces) return current;
      } catch {
        // Битый package.json не повод падать: поднимаемся выше.
      }
    }

    const parent = path.dirname(current);
    if (parent === current) return path.resolve(startDir);
    current = parent;
  }
}

/** Абсолютный путь остаётся как есть, относительный — от корня монорепо. */
export function resolveFromRepoRoot(
  target: string,
  startDir: string = process.cwd(),
): string {
  return path.isAbsolute(target) ? target : path.resolve(findRepoRoot(startDir), target);
}
