import { ScraperError } from "./scrapers/base";

/**
 * Разбор ответа модели как JSON-объекта.
 *
 * Ответ может прийти с markdown-обёрткой или с текстом вокруг JSON — берём
 * самый внешний объект. Нечитаемый ответ — ScraperError (не тишина).
 */
export function parseModelJson(raw: string, label = "Перевод"): Record<string, unknown> {
  const text = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  const candidate = start >= 0 && end > start ? text.slice(start, end + 1) : text;

  try {
    const parsed: unknown = JSON.parse(candidate);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("не объект");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    throw new ScraperError(
      `${label}: ответ модели не разобран как JSON (${error instanceof Error ? error.message : "ошибка"})`,
    );
  }
}
