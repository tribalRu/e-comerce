import fs from "node:fs";
import path from "node:path";
import { resolveFromRepoRoot } from "../../src/lib/paths";

export const MATTEL_FIXTURES_DIR = resolveFromRepoRoot("mini-services/importer/tests/fixtures/mattel");
export const TOYBYTOY_FIXTURES_DIR = resolveFromRepoRoot(
  "mini-services/importer/tests/fixtures/toybytoy",
);

/**
 * Загрузка файлов из fixtures/mattel относительно репо (2 × 1–2 МБ JSON-LD).
 */
export function loadFixtureJson(fileName: string): Record<string, unknown> {
  const filePath = path.join(MATTEL_FIXTURES_DIR, fileName);
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>;
}

export function loadFixture(fileName: string): string {
  const filePath = path.join(MATTEL_FIXTURES_DIR, fileName);
  return fs.readFileSync(filePath, "utf8");
}

/** HTML-фрагмент статьи toybytoy (см. fixtures/toybytoy). */
export function loadToybytoyFixture(fileName: string): string {
  const filePath = path.join(TOYBYTOY_FIXTURES_DIR, fileName);
  return fs.readFileSync(filePath, "utf8");
}

export const MATTEL_BARBIE_FIXTURE = "barbie-signature-dia-de-muertos-2026-ken-doll-jjx97.json";
export const MATTEL_MONSTER_HIGH_FIXTURE = "monster-high-x-universal-monsters-dracula-doll-jkm50.json";
export const TOYBYTOY_BARBIE_FIXTURE = "barbie-atelier-1.html";
