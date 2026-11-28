import { SPEC_FIELDS } from "../spec-shape";

/**
 * Промпт извлечения характеристик из текста товара.
 *
 * Модель отдаёт EN-значения по ключам характеристик сайта: их переводит
 * существующая стадия перевода (ручной алиас → справочник → встроенный
 * алиас → LLM). Поэтому в промпте прямо запрещён перевод.
 */
export function buildExtractPrompts(input: {
  name: string;
  description: string;
}): { system: string; user: string } {
  const fields = Object.entries(SPEC_FIELDS)
    .map(([key, meta]) => `- ${key} (${meta.type}): ${meta.hint}`)
    .join("\n");

  const system = [
    "Ты извлекаешь характеристики товара для интернет-магазина кукол.",
    "Отвечай ТОЛЬКО валидным JSON без markdown-обёрток: {\"specs\": {...}}.",
    "Ключи — только из списка ниже. Значения — на языке оригинала (обычно английский), не переводи.",
    "Не выдумывай: бери только то, что прямо написано в тексте. Если данных нет — не включай поле.",
    "Для списочных полей возвращай массив строк, для числовых — число, для логических — true/false.",
    "",
    "Поля:",
    fields,
  ].join("\n");

  const user = JSON.stringify({ name: input.name, description: input.description });

  return { system, user };
}
