import type { Job } from "bullmq";
import type { ImportItem } from "../generated/prisma";
import { db } from "../lib/db";
import { env } from "../lib/env";
import { extractSpecs } from "../lib/extract-specs";
import { countReasons, processImages } from "../lib/images";
import { logger } from "../lib/logger";
import {
  InvalidScrapedDataError,
  ProviderAuthError,
  ProviderNotConfiguredError,
  ProviderQuotaError,
  RateLimitError,
  ScraperError,
  UnsupportedSourceError,
  getScraper,
  normalizedItemSchema,
  type NormalizedItem,
} from "../lib/scrapers";
import { extractSourceCodes, mergeSourceCodes } from "../lib/scrapers/source-codes";
import { pickOriginalSpecs } from "../lib/original-specs";
import { YOULOVEIT_SOURCE } from "../lib/scrapers/youloveit";
import type { ItemDetails } from "../lib/item-details";
import { SiteApiError, createDraft, lookup, updateScrapeData } from "../lib/siteApi";
import type { ScrapeJobData } from "../types/import";
import { translateProduct } from "../lib/translate";
import { enrichImages } from "./enrich-images";
import { finalizeImport, type ImportFinalStatus } from "./import-state";
import { pruneImports, pruneScraperLogs } from "./retention";

/**
 * Обработка одной задачи импорта.
 *
 * Воркер не знает инвариантов каталога: Product создаёт сайт в ответ на
 * POST /api/internal/catalog/drafts. Здесь только цикл по ImportItem,
 * классификация ошибок и аккуратные ретраи.
 */

export interface ProcessImportResult {
  importId: number;
  status: ImportFinalStatus | "failed";
  created: number;
  skipped: number;
  updated: number;
  failed: number;
  pending: number;
}

type ItemOutcome = "created" | "skipped" | "updated" | "failed" | "retry";

interface ClassifiedError {
  retryable: boolean;
  code: string;
  message: string;
}

const MAX_ERROR_LENGTH = 300;

export async function processImport(job: Job<ScrapeJobData>): Promise<ProcessImportResult> {
  const { importId } = job.data;

  const record = await db.import.findUnique({
    where: { id: importId },
    include: { items: { orderBy: { id: "asc" } } },
  });

  if (!record) {
    logger.warn({ importId, jobId: job.id }, "Импорт не найден — задача пропущена");
    return { importId, status: "failed", created: 0, skipped: 0, updated: 0, failed: 0, pending: 0 };
  }

  // Импорт, уже помеченный failed (например, очередь была недоступна), не трогаем.
  if (record.status === "failed") {
    logger.info(
      { importId, jobId: job.id, status: record.status },
      "Импорт уже failed — задача завершается без работы",
    );
    return { importId, status: "failed", created: 0, skipped: 0, updated: 0, failed: 0, pending: 0 };
  }

  await db.import.update({
    where: { id: importId },
    data: { status: "processing" },
  });

  const counts = { created: 0, skipped: 0, updated: 0, failed: 0, pending: 0 };

  for (const item of record.items) {
    // Повторная попытка задачи берёт только незавершённые элементы.
    if (item.status !== "pending" && item.status !== "processing") continue;

    const outcome = await processItem(job, item, record.kind);
    if (outcome === "retry") {
      counts.pending += 1;
    } else {
      counts[outcome] += 1;
    }
  }

  if (counts.pending > 0) {
    // Элементы остались в pending: BullMQ должен повторить задачу целиком.
    logger.warn(
      {
        importId,
        jobId: job.id,
        attemptsMade: job.attemptsMade,
        attempts: job.opts.attempts,
        pending: counts.pending,
      },
      "Часть элементов не обработана — задача будет повторена",
    );

    throw new Error(
      `Импорт ${importId}: ${counts.pending} элемент(ов) будут повторены`,
    );
  }

  const status = await finalizeImport(importId);
  await pruneRetentionSafely();
  return { importId, status, ...counts };
}

async function processItem(
  job: Job<ScrapeJobData>,
  item: ImportItem,
  kind: string,
): Promise<ItemOutcome> {
  const finalAttempt = isFinalAttempt(job);

  await saveItem(item.id, { status: "processing", error: null });
  logger.debug(
    { importId: item.importId, itemId: item.id, source: item.source, status: "processing" },
    "Элемент импорта в обработке",
  );

  try {
    if (kind === "refresh") {
      return await processRefreshItem(item);
    }

    const knownProductId = await findExistingProduct(item);
    if (knownProductId !== null) {
      await saveItem(item.id, {
        status: "skipped",
        productId: knownProductId,
        error: null,
      });
      logger.info(
        {
          importId: item.importId,
          itemId: item.id,
          source: item.source,
          status: "skipped",
          productId: knownProductId,
        },
        "Товар уже есть на сайте — элемент пропущен",
      );
      return "skipped";
    }

    const scrapedItem = await scrape(item);
    // Общий бюджет LLM-стадий на товар: извлечение и перевод.
    const deadline = Date.now() + env.TRANSLATE_TOTAL_TIMEOUT_MS;
    const scraped = await extractSpecsSafely(scrapedItem, deadline);
    // Коды площадок: URL даёт ASIN/TCIN/itemId детерминированно, адаптер
    // может дополнить кодами из тела страницы (его значения приоритетнее)
    const sourceCodes = mergeSourceCodes(
      extractSourceCodes(item.source, item.url),
      scraped.sourceCodes,
    );
    const draft = await createDraft({
      // Идентичность товара — нормализованный URL из ImportItem: по нему же
      // работает lookup, поэтому дубликатов не будет.
      sourceUrl: item.url,
      sourceSite: item.source,
      name: scraped.name,
      brand: scraped.brand,
      description: scraped.description,
      originalPrice: scraped.originalPrice,
      originalCurrency: scraped.originalCurrency,
      specs: scraped.specs,
      sourceCodes,
      // EN-оригиналы для учёта: из сырых характеристик до перевода.
      // Refresh их не перезаписывает (инвариант: учётные данные правит админ).
      ...pickOriginalSpecs(scraped.specs),
    });

    const status = draft.existed ? "skipped" : "created";
    await saveItem(item.id, {
      status,
      productId: draft.productId,
      error: null,
    });

    logger.info(
      {
        importId: item.importId,
        itemId: item.id,
        source: item.source,
        status,
        productId: draft.productId,
        existed: draft.existed,
      },
      draft.existed
        ? "Черновик уже существовал — элемент пропущен"
        : "Черновик создан на сайте",
    );

    // Картинки обрабатываются только для нового товара. Любая ошибка pipeline
    // не меняет статус created и не должна приводить к повтору задачи: товар
    // уже существует на сайте.
    if (status === "created") {
      // Обогащение (этап 9): выloveit/mattel как приоритетный источник фото.
      // Сбой этапа не влияет на исход импорта — остаётся фолбек на картинки
      // исходного URL.
      const enrichment = await enrichImagesSafely({
        itemId: item.id,
        productId: draft.productId,
        itemUrl: item.url,
        source: item.source,
        name: scraped.name,
        brand: scraped.brand ?? null,
      });

      const imageItem = withFallbackImages(scraped, enrichment.autoItem);
      await processImagesSafely(item, imageItem, draft.productId);

      // Перевод (этап 9): name/description/brand/specs → RU. Мягкая стадия:
      // без настроенных провайдеров или при ошибке черновик остаётся EN.
      const translation = await translateSafely(draft.productId, scraped, deadline);

      // Детали для админки: источники фото/описания и провайдер перевода
      await saveItem(item.id, {
        status,
        productId: draft.productId,
        error: null,
        details: JSON.stringify({
          photoSource: enrichment.autoSource ?? "original",
          descriptionSource: item.source,
          translationProvider: translation.provider,
          translationWarnings: translation.warnings,
          originalName: scraped.name,
        } satisfies ItemDetails),
      });
    }

    return status;
  } catch (error) {
    const failure = classifyError(error);

    if (failure.retryable && !finalAttempt) {
      await saveItem(item.id, { status: "pending", error: null });
      logger.warn(
        {
          importId: item.importId,
          itemId: item.id,
          source: item.source,
          status: "pending",
          code: failure.code,
          message: failure.message,
          attemptsMade: job.attemptsMade,
          attempts: job.opts.attempts,
        },
        "Элемент будет повторён вместе с задачей",
      );
      return "retry";
    }

    await saveItem(item.id, { status: "failed", error: failure.message });
    logger.warn(
      {
        importId: item.importId,
        itemId: item.id,
        source: item.source,
        status: "failed",
        code: failure.code,
        message: failure.message,
        finalAttempt,
      },
      "Элемент импорта не обработан",
    );
    return "failed";
  }
}

/**
 * Refresh существующего товара: без lookup и createDraft. Обновляем только
 * данные источника (имя/бренд не трогаем), дописываем новые фото и помечаем
 * элемент updated. Цена, статус и прочие поля каталога остаются за админом.
 */
/** Ретеншн не влияет на результат импорта: сбой только в лог. */
async function pruneRetentionSafely(): Promise<void> {
  try {
    await pruneImports();
    await pruneScraperLogs();
  } catch (error) {
    logger.warn({ err: error }, "Ретеншн не выполнен — попробуется после следующего импорта");
  }
}
async function processRefreshItem(item: ImportItem): Promise<ItemOutcome> {
  if (item.productId === null) {
    await saveItem(item.id, {
      status: "failed",
      error: "Не указан товар для обновления",
    });
    return "failed";
  }

  const scraped = await extractSpecsSafely(await scrape(item));

  await updateScrapeData(item.productId, {
    ...(scraped.originalPrice !== undefined
      ? { originalPrice: scraped.originalPrice }
      : {}),
    ...(scraped.originalCurrency
      ? { originalCurrency: scraped.originalCurrency }
      : {}),
    lastScrapedAt: new Date().toISOString(),
    ...(scraped.description
      ? { descriptionIfEmpty: scraped.description }
      : {}),
    // Сырые EN-характеристики и коды площадок: сайт приводит структуру,
    // переводимые поля (name/description) при refresh не трогаем
    ...(scraped.specs ? { specs: scraped.specs } : {}),
    ...(Object.keys(mergeSourceCodes(extractSourceCodes(item.source, item.url), scraped.sourceCodes)).length > 0
      ? { sourceCodes: mergeSourceCodes(extractSourceCodes(item.source, item.url), scraped.sourceCodes) }
      : {}),
  });

  await processImagesSafely(item, scraped, item.productId, true);

  await saveItem(item.id, {
    status: "updated",
    productId: item.productId,
    error: null,
    details: JSON.stringify({
      photoSource: "original",
      descriptionSource: item.source,
      translationProvider: null,
      translationWarnings: 0,
    } satisfies ItemDetails),
  });

  logger.info(
    {
      importId: item.importId,
      itemId: item.id,
      productId: item.productId,
      source: item.source,
      status: "updated",
    },
    "Данные товара обновлены",
  );

  return "updated";
}

/**
 * Фото фолбэка (youloveit/mattel) идут первыми — они приоритетные,
 * но фото исходной страницы не выбрасываются: добавляются следом.
 */
function withFallbackImages(
  scraped: NormalizedItem,
  autoItem: NormalizedItem | null,
): NormalizedItem {
  if (!autoItem) return scraped;

  const seen = new Set<string>();
  const images = [...autoItem.images, ...scraped.images].filter((image) => {
    if (seen.has(image.url)) return false;
    seen.add(image.url);
    return true;
  });

  return { ...scraped, images };
}

/** Pipeline изображений: статус элемента уже created, ошибки только логируются. */
async function processImagesSafely(
  item: ImportItem,
  scraped: NormalizedItem,
  productId: number,
  refreshOnly = false,
): Promise<void> {
  try {
    const stats = await processImages(scraped, productId, { refreshOnly });

    logger.info(
      {
        importId: item.importId,
        itemId: item.id,
        productId,
        source: scraped.source,
        considered: stats.considered,
        downloaded: stats.downloaded,
        accepted: stats.accepted,
        registered: stats.registered,
        seenSkipped: stats.seenSkipped,
        skipped: stats.skipped.length,
        failed: stats.failed.length,
        skipReasons: countReasons(stats.skipped),
        failReasons: countReasons(stats.failed),
      },
      "Изображения товара обработаны",
    );
  } catch (error) {
    logger.warn(
      {
        importId: item.importId,
        itemId: item.id,
        productId,
        reason: error instanceof Error ? error.name : "unknown",
        message: limitMessage(
          error instanceof Error ? error.message : "неизвестная ошибка pipeline",
        ),
      },
      "Изображения товара не обработаны — элемент остаётся created",
    );
  }
}

/** Результат стадии перевода для деталей элемента импорта */
interface TranslationOutcome {
  provider: string | null;
  warnings: number;
}

/**
 * Извлечение характеристик из текста товара (этап 9): мягкая стадия.
 * Ошибка не ломает импорт — товар остаётся с данными источника.
 * Детерминированные значения (разбор атрибутов источника) приоритетнее.
 */
async function extractSpecsSafely(
  scraped: NormalizedItem,
  deadline?: number,
): Promise<NormalizedItem> {
  // YouLoveIt — источник фотографий: описание общего характера, извлечение
  // характеристик из него даёт выдумки.
  if (scraped.source === YOULOVEIT_SOURCE) return scraped;

  try {
    const extracted = await extractSpecs(
      {
        name: scraped.name,
        description: scraped.description ?? null,
      },
      { deadline },
    );

    if (extracted === null || Object.keys(extracted.specs).length === 0) return scraped;

    return { ...scraped, specs: { ...extracted.specs, ...scraped.specs } };
  } catch (error) {
    logger.warn(
      {
        reason: error instanceof Error ? error.name : "unknown",
        message: limitMessage(
          error instanceof Error ? error.message : "неизвестная ошибка извлечения",
        ),
      },
      "Характеристики не извлечены — товар остаётся с данными источника",
    );
    return scraped;
  }
}

/**
 * Перевод черновика (этап 9): RU-значения уходят тем же scrape-data PATCH.
 * Ошибки только логируются — админ перереводит кнопкой в карточке товара.
 */
async function translateSafely(
  productId: number,
  scraped: NormalizedItem,
  deadline?: number,
): Promise<TranslationOutcome> {
  try {
    const translated = await translateProduct(
      {
        name: scraped.name,
        description: scraped.description ?? null,
        brand: scraped.brand ?? null,
        specs: scraped.specs ?? null,
      },
      { deadline },
    );

    if (translated === null) {
      logger.info(
        { productId },
        "Перевод пропущен: провайдеры не настроены или SCRAPER_MODE=stub",
      );
      return { provider: null, warnings: 0 };
    }

    await updateScrapeData(productId, {
      name: translated.nameRu,
      brand: translated.brandRu ?? undefined,
      description: translated.descriptionRu,
      specs: translated.specs,
      translatedAt: new Date().toISOString(),
    });

    logger.info(
      {
        productId,
        provider: translated.provider,
        warnings: translated.warnings.length,
      },
      "Черновик переведён на русский",
    );

    return { provider: translated.provider, warnings: translated.warnings.length };
  } catch (error) {
    logger.warn(
      {
        productId,
        reason: error instanceof Error ? error.name : "unknown",
        message: limitMessage(
          error instanceof Error ? error.message : "неизвестная ошибка перевода",
        ),
      },
      "Перевод не выполнен — черновик остаётся с EN-данными",
    );
    return { provider: null, warnings: 0 };
  }
}

/**
 * Обогащение картинками (этап 9): ошибки этапа не меняют исход импорта —
 * возвращается null, и картинки берутся из исходного URL.
 */
async function enrichImagesSafely(params: {
  itemId: number;
  productId: number;
  itemUrl: string;
  source: string;
  name: string;
  brand: string | null;
}): Promise<{ autoItem: NormalizedItem | null; autoSource: "youloveit" | "mattel" | null }> {
  try {
    const result = await enrichImages(params);
    if (result.warning) {
      logger.info(
        { itemId: params.itemId, productId: params.productId, warning: result.warning },
        "Обогащение: источник фото не найден",
      );
    }
    return { autoItem: result.autoItem, autoSource: result.autoSource };
  } catch (error) {
    logger.warn(
      {
        itemId: params.itemId,
        productId: params.productId,
        reason: error instanceof Error ? error.name : "unknown",
        message: limitMessage(
          error instanceof Error ? error.message : "неизвестная ошибка обогащения",
        ),
      },
      "Обогащение не выполнено — картинки из исходного URL",
    );
    return { autoItem: null, autoSource: null };
  }
}

/** Известный productId (Этап 3) или поиск по sourceUrl через API сайта. */
async function findExistingProduct(item: ImportItem): Promise<number | null> {
  if (item.productId !== null) return item.productId;

  const found = await lookup([item.url]);
  const productId = found[item.url];

  return typeof productId === "number" ? productId : null;
}

/** Скрапинг и проверка результата схемой NormalizedItem. */
async function scrape(item: ImportItem): Promise<NormalizedItem> {
  const adapter = getScraper(item.source);
  const raw = await adapter.fetch(item.url);
  const parsed = normalizedItemSchema.safeParse(raw);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "item"}: ${issue.message}`)
      .join("; ");

    throw new InvalidScrapedDataError(
      `Адаптер источника вернул некорректные данные: ${details}`,
    );
  }

  return parsed.data;
}

/** Последняя ли это попытка задачи. attempts/attemptsMade берём из BullMQ. */
function isFinalAttempt(job: Job): boolean {
  const attempts = job.opts.attempts ?? 1;

  // attemptsMade включает и перезапуски после stalled, поэтому не полагаемся
  // на точное число выполнений — только на состояние самой задачи.
  return job.attemptsMade + 1 >= attempts;
}

function classifyError(error: unknown): ClassifiedError {
  if (error instanceof InvalidScrapedDataError) {
    return {
      retryable: false,
      code: "INVALID_SCRAPED_DATA",
      message: limitMessage(error.message),
    };
  }

  if (error instanceof UnsupportedSourceError) {
    return {
      retryable: false,
      code: "UNSUPPORTED_SOURCE",
      message: limitMessage(error.message),
    };
  }

  // Провайдерские ошибки нересурсные: ключ, квота, отсутствие настройки.
  // Проверяются раньше ScraperError, иначе попали бы в ретраи.
  if (error instanceof ProviderNotConfiguredError) {
    return {
      retryable: false,
      code: "PROVIDER_NOT_CONFIGURED",
      message: limitMessage(error.message),
    };
  }

  if (error instanceof ProviderAuthError) {
    return {
      retryable: false,
      code: "PROVIDER_AUTH",
      message: limitMessage(error.message),
    };
  }

  if (error instanceof ProviderQuotaError) {
    return {
      retryable: false,
      code: "PROVIDER_QUOTA",
      message: limitMessage(error.message),
    };
  }

  if (error instanceof RateLimitError) {
    return {
      retryable: true,
      code: "RATE_LIMIT",
      message: limitMessage(error.message),
    };
  }

  if (error instanceof ScraperError) {
    return {
      retryable: true,
      code: "SCRAPER_ERROR",
      message: limitMessage(error.message),
    };
  }

  if (error instanceof SiteApiError) {
    // 404 при refresh: товар удалён на сайте — повтор не поможет.
    if (error.status === 404) {
      return {
        retryable: false,
        code: error.code,
        message: "Товар не найден",
      };
    }

    return {
      retryable: error.retryable,
      code: error.code,
      message: limitMessage(error.message),
    };
  }

  // Неизвестная ошибка: считаем временной (сеть, БД, блокировка) и повторяем.
  logger.debug({ err: error }, "Неизвестная ошибка обработки элемента импорта");

  return {
    retryable: true,
    code: "UNKNOWN",
    message: "Не удалось обработать элемент",
  };
}

/** Короткое сообщение без stack trace и секретов. */
function limitMessage(message: string): string {
  const normalized = message.replace(/\s+/g, " ").trim();
  return normalized.length > MAX_ERROR_LENGTH
    ? `${normalized.slice(0, MAX_ERROR_LENGTH - 1)}…`
    : normalized;
}

/** Каждый переход статуса — отдельная запись: прогресс виден сразу. */
async function saveItem(
  itemId: number,
  data: {
    status: string;
    productId?: number;
    error: string | null;
    details?: string | null;
  },
): Promise<void> {
  await db.importItem.update({
    where: { id: itemId },
    data,
  });
}
