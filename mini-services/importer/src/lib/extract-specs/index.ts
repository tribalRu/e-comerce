import { z } from "zod";
import { env } from "../env";
import { logger } from "../logger";
import { parseModelJson } from "../llm-json";
import { normalizeSpecs } from "../spec-shape";
import { ProviderNotConfiguredError, ScraperError } from "../scrapers/base";
import { translationChain } from "../translate/providers";
import { buildExtractPrompts } from "./prompt";

/**
 * Стадия LLM-извлечения характеристик из текста товара.
 *
 * Источники без структуры характеристик (Mattel, Target, YouLoveIt) и
 * Amazon/Walmart, у которых богатая информация лежит в буллетах описания,
 * дают характеристики только из текста. Стадия возвращает EN-значения по
 * ключам сайта: их переводит существующая стадия перевода.
 *
 * Цепочка провайдеров — та же, что у перевода (TRANSLATE_PROVIDER_CHAIN).
 * Ни один провайдер не настроен или SCRAPER_MODE=stub → null: стадия
 * пропускается. Настоящая ошибка провайдера — исключение, воркер ловит его
 * сам и оставляет товар с данными источника.
 */

/** Максимальная длина описания в промпте. */
const MAX_DESCRIPTION_LENGTH = 6000;

/**
 * Ответ модели: объект характеристик.
 *
 * Модель отдаёт и обёртку {"specs": {...}}, и плоский объект характеристик —
 * второй формат раньше проглатывался .default({}) и давал тихо 0 полей.
 */
const extractResponseSchema = z.union([
  z.object({ specs: z.record(z.string(), z.unknown()) }),
  z.record(z.string(), z.unknown()),
]);

export interface ExtractSpecsInput {
  name: string;
  description?: string | null;
}

export interface ExtractSpecsResult {
  /** Характеристики в форме сайта (EN-значения). */
  specs: Record<string, unknown>;
  /** Провайдер, которым получен ответ. */
  provider: string;
}

export async function extractSpecs(
  input: ExtractSpecsInput,
  options: { deadline?: number } = {},
): Promise<ExtractSpecsResult | null> {
  if (env.SCRAPER_MODE === "stub") return null;

  const description = (input.description ?? "").trim();
  if (description === "") return null;

  const chain = translationChain().filter((provider) => provider.isConfigured());
  if (chain.length === 0) {
    logger.info("Извлечение характеристик пропущено: ни один провайдер не настроен");
    return null;
  }

  const { system, user } = buildExtractPrompts({
    name: input.name,
    description: description.slice(0, MAX_DESCRIPTION_LENGTH),
  });

  // Бюджет времени на всю цепочку: остаток делится между провайдерами.
  // Воркер задаёт общий бюджет на товар (извлечение + перевод).
  const deadline = options.deadline ?? Date.now() + env.TRANSLATE_TOTAL_TIMEOUT_MS;
  const errors: string[] = [];
  let notConfigured = 0;

  for (const provider of chain) {
    if (Date.now() >= deadline) {
      errors.push(`${provider.name}: бюджет времени исчерпан`);
      logger.warn(
        { provider: provider.name },
        "Бюджет времени извлечения исчерпан — цепочка остановлена",
      );
      break;
    }

    try {
      const raw = await provider.complete(system, user, { deadline });
      const parsed = extractResponseSchema.safeParse(
        parseModelJson(raw, "Извлечение характеристик"),
      );
      if (!parsed.success) {
        throw new ScraperError(
          `Извлечение характеристик: ответ модели не прошёл проверку (${parsed.error.issues
            .map((issue) => `${issue.path.join(".") || "ответ"}: ${issue.message}`)
            .join("; ")})`,
        );
      }

      const data = parsed.data;
      const wrapped = "specs" in data ? data.specs : undefined;
      const specs = normalizeSpecs(
        typeof wrapped === "object" && wrapped !== null && !Array.isArray(wrapped)
          ? wrapped
          : data,
      );
      logger.info(
        { provider: provider.name, fields: Object.keys(specs).length },
        "Характеристики извлечены из текста товара",
      );

      return { specs, provider: provider.name };
    } catch (error) {
      // Провайдер не настроен (нет SDK/конфига) — это не поломка: идём к
      // следующему провайдеру цепочки.
      if (error instanceof ProviderNotConfiguredError) {
        notConfigured += 1;
        logger.info(
          { provider: provider.name, reason: error.message },
          "Провайдер извлечения не настроен — пропускаем",
        );
        continue;
      }

      const message = error instanceof Error ? error.message : "неизвестная ошибка";
      errors.push(`${provider.name}: ${message}`);
      logger.warn(
        { provider: provider.name, reason: message },
        "Провайдер извлечения не ответил — следующий по цепочке",
      );
    }
  }

  // Реальных ошибок не было — настраивать нечего: мягкий пропуск.
  if (errors.length === 0) {
    logger.info(
      { providers: chain.length, notConfigured },
      "Извлечение характеристик пропущено: ни один провайдер не настроен",
    );
    return null;
  }

  throw new ScraperError(
    `Ни один провайдер извлечения не сработал (${errors.join("; ")})`,
  );
}
