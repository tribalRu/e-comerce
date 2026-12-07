/**
 * Оригиналы EN для учёта (закупка/склад): линейка и персонаж в том виде, в каком
 * их вернул источник, до перевода. Витрина эти значения не показывает.
 */
export function pickOriginalSpecs(specs: Record<string, unknown> | undefined): {
  lineOriginal?: string;
  characterOriginal?: string;
} {
  const result: { lineOriginal?: string; characterOriginal?: string } = {};

  const line = originalValue(specs?.productLine);
  if (line) result.lineOriginal = line;

  const character = originalValue(specs?.character);
  if (character) result.characterOriginal = character;

  return result;
}

/** Строка EN без пробелов по краям, не длиннее лимита колонки (80). */
function originalValue(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed.slice(0, 80);
}
