import { z } from "zod";
import { ImporterError } from "../errors";

/**
 * Контракт данных скраперов и классы их ошибок.
 *
 * Адаптер источника (Этап 5) отвечает только за получение нормализованных
 * данных товара. Всё, что связано с каталогом (draft, цена 0, категория,
 * slug), остаётся на стороне сайта — воркер лишь передаёт эти данные в
 * подписанный внутренний API.
 */

export const normalizedImageSchema = z.object({
  url: z.string().trim().url().max(2048),
  alt: z.string().trim().max(500).optional(),
});

/**
 * Характеристики источника в сыром виде (значения EN): произвольные пары
 * ключ/значение из таблиц атрибутов Amazon/Target/Walmart. Структуру
 * приводит к ProductSpecs сайт (внутренний API), поэтому здесь — свободная
 * схема; известные ключи см. в docs этапа 9.
 */
export const scrapedSpecsSchema = z.record(z.string(), z.unknown());

/** Коды площадок: ASIN/TCIN/DPCI/walmartId/артикул Mattel/UPC — как в источнике. */
export const scrapedSourceCodesSchema = z
  .object({
    amazon: z.string().trim().min(1).max(32).optional(),
    target: z.string().trim().min(1).max(32).optional(),
    walmart: z.string().trim().min(1).max(32).optional(),
    mattel: z.string().trim().min(1).max(32).optional(),
    upc: z.string().trim().min(8).max(14).optional(),
    // SKU производителя (Defa Lucy и др.)
    sku: z.string().trim().min(1).max(32).optional(),
  })
  .partial();

export const normalizedItemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(20_000).optional(),
  originalPrice: z.number().finite().nonnegative().max(100_000_000).optional(),
  originalCurrency: z.string().trim().min(1).max(8).optional(),
  images: z.array(normalizedImageSchema).max(50),
  sourceUrl: z.string().trim().url().max(2048),
  source: z.string().trim().min(1).max(32),
  // Обогащение (этап 9): сырые характеристики и коды площадок — optional,
  // адаптеры заполняют по мере возможностей
  specs: scrapedSpecsSchema.optional(),
  sourceCodes: scrapedSourceCodesSchema.optional(),
});

export type NormalizedImage = z.infer<typeof normalizedImageSchema>;
export type ScrapedSpecs = z.infer<typeof scrapedSpecsSchema>;
export type ScrapedSourceCodes = z.infer<typeof scrapedSourceCodesSchema>;
export type NormalizedItem = z.infer<typeof normalizedItemSchema>;

/** Адаптер одного источника: URL → нормализованные данные товара. */
export interface ScraperAdapter {
  fetch(url: string): Promise<NormalizedItem>;
  /**
   * Страница описывает несколько товаров (линейка/набор): все варианты.
   * Необязателен; реализует только YouLoveIt.
   */
  fetchMany?(url: string): Promise<NormalizedItem[]>;
}

/** Базовая ретраибельная ошибка скрапера. */
export class ScraperError extends ImporterError {}

/** Источник ограничил частоту запросов — попытку имеет смысл повторить. */
export class RateLimitError extends ScraperError {}

/** Источник вернул данные, не проходящие схему: повтор не поможет. */
export class InvalidScrapedDataError extends ScraperError {}

/**
 * Провайдер отклонил ключ (HTTP 401/403).
 *
 * Наследуется от ScraperError, но в classifyError проверяется раньше:
 * повтор с тем же ключом бессмысленен.
 */
export class ProviderAuthError extends ScraperError {}

/** У провайдера закончились кредиты или квота (HTTP 402): повтор не поможет. */
export class ProviderQuotaError extends ScraperError {}

/** Провайдер не настроен (нет ключа/адаптера): повтор не поможет. */
export class ProviderNotConfiguredError extends ScraperError {}

/** Источник не поддерживается (или для него ещё нет адаптера). */
export class UnsupportedSourceError extends ScraperError {
  constructor(target: string) {
    super(
      `Источник не поддерживается: ${describeSource(target)}. ` +
        "Поддерживаются: amazon.com, walmart.com, target.com, mattel.com, youloveit.com",
    );
  }
}

/** В сообщении показываем только хост — без query-параметров и токенов. */
function describeSource(target: string): string {
  try {
    return new URL(target).hostname;
  } catch {
    return target.trim() || "некорректный URL";
  }
}
