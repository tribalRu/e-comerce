import { NextResponse } from "next/server";
import {
  DatabaseError,
  QueueError,
  ValidationError,
  errorResponse,
} from "@/lib/api/errors";
import { serializeCreateImport } from "@/lib/api/serialize";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { enqueueImport, withTimeout } from "@/lib/queue";
import { lookup } from "@/lib/siteApi";
import { detectSource, normalizeUrl, type SourceName } from "@/lib/sources";
import {
  formatZodIssues,
  importRequestSchema,
} from "@/lib/validation/import";

/**
 * POST /api/imports — принять 1–5 URL и поставить импорт в очередь.
 *
 * Скрапинг здесь не выполняется: создаются Import + ImportItem (status pending)
 * и задача BullMQ с jobId import-<id>. Обработка — задача воркера (этап 4).
 * Доступ только для админа: cookie km_admin + проверка Origin на мутации.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const QUEUE_TIMEOUT_MS = 2_000;
const QUEUE_UNAVAILABLE = "Очередь недоступна";

interface NormalizedUrl {
  url: string;
  source: SourceName;
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    requireAdmin(request);

    const payload = await readJsonBody(request);
    const parsed = importRequestSchema.safeParse(payload);

    if (!parsed.success) {
      throw new ValidationError(
        "Некорректные данные запроса",
        formatZodIssues(parsed.error),
      );
    }

    // detectSource → normalizeUrl для каждого URL; дубликаты — после нормализации.
    const normalized = normalizeUrls(parsed.data.urls);

    const existingProducts = await lookupExistingProducts(
      normalized.map((item) => item.url),
    );
    const created = await createImport(normalized, existingProducts);

    await enqueueOrFail(created.id);

    logger.info(
      {
        importId: created.id,
        totalItems: created.totalItems,
        existingProducts: existingProducts.size,
      },
      "Импорт создан и поставлен в очередь",
    );

    return NextResponse.json(serializeCreateImport(created), {
      status: 201,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Читает JSON-тело; пустое или битое тело — 400, а не 500. */
async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ValidationError("Тело запроса должно быть корректным JSON");
  }
}

/**
 * Нормализует все URL и отклоняет дубликаты, которые стали одинаковыми
 * после удаления трекинговых параметров (например, разные utm_*).
 */
function normalizeUrls(urls: string[]): NormalizedUrl[] {
  const seen = new Set<string>();

  return urls.map((rawUrl, index) => {
    const source = detectSource(rawUrl);
    const url = normalizeUrl(rawUrl, source);

    if (seen.has(url)) {
      throw new ValidationError("URL повторяются после нормализации", [
        `urls.${index}: дубликат URL после нормализации`,
      ]);
    }

    seen.add(url);
    return { url, source };
  });
}

/**
 * Товары, которые уже есть в каталоге по sourceUrl (повторный импорт).
 *
 * Каталог живёт в БД сайта, поэтому importer спрашивает его через внутренний
 * API. Для этого вызова — жёсткий таймаут 2 с и одна попытка: недоступность
 * сайта не должна задерживать постановку импорта в очередь. Если сайт не
 * ответил, Import создаётся с productId = null; дубликаты определит воркер.
 */
async function lookupExistingProducts(
  urls: string[],
): Promise<Map<string, number>> {
  try {
    const found = await lookup(urls, { timeoutMs: 2_000, maxAttempts: 1 });
    return new Map(Object.entries(found));
  } catch (error) {
    logger.warn(
      { err: error, urls: urls.length },
      "Не удалось проверить товары через сайт; импорт продолжится без привязки",
    );
    return new Map();
  }
}

/** Создаёт Import и по ImportItem на каждый URL одной транзакцией. */
async function createImport(
  normalized: NormalizedUrl[],
  existingProducts: Map<string, number>,
) {
  try {
    return await db.import.create({
      data: {
        status: "pending",
        totalItems: normalized.length,
        items: {
          create: normalized.map(({ url, source }) => ({
            url,
            source,
            status: "pending",
            // Существующий товар привязываем сразу: воркер пометит элемент skipped.
            productId: existingProducts.get(url) ?? null,
          })),
        },
      },
      include: { items: { orderBy: { id: "asc" } } },
    });
  } catch (error) {
    throw new DatabaseError("Не удалось создать импорт", { cause: error });
  }
}

/**
 * Ставит импорт в очередь с таймаутом. Продюсер работает с
 * enableOfflineQueue: false, поэтому при остановленном Redis add() падает
 * сразу; таймаут — страховка на случай зависшего соединения.
 */
async function enqueueOrFail(importId: number): Promise<void> {
  try {
    await withTimeout(
      enqueueImport(importId),
      QUEUE_TIMEOUT_MS,
      "Очередь не ответила вовремя",
    );
  } catch (error) {
    await markImportFailed(importId);

    throw new QueueError("Не удалось поставить импорт в очередь", {
      cause: error,
    });
  }
}

/** Импорт без задачи навсегда остался бы pending — фиксируем failed. */
async function markImportFailed(importId: number): Promise<void> {
  try {
    await db.$transaction([
      db.import.update({
        where: { id: importId },
        data: { status: "failed" },
      }),
      db.importItem.updateMany({
        where: { importId },
        data: { status: "failed", error: QUEUE_UNAVAILABLE },
      }),
    ]);
  } catch (updateError) {
    logger.error(
      { err: updateError, importId },
      "Не удалось пометить импорт как failed после ошибки очереди",
    );
  }
}
