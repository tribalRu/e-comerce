import { NextResponse } from "next/server";
import {
  DatabaseError,
  QueueError,
  RateLimitedError,
  ValidationError,
  errorResponse,
} from "@/lib/api/errors";
import { serializeCreateImport, serializeImportList } from "@/lib/api/serialize";
import { readSignedBody } from "@/lib/internal-auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { enqueueImport, withTimeout } from "@/lib/queue";
import { lookup } from "@/lib/siteApi";
import { detectSource, normalizeUrl, type SourceName } from "@/lib/sources";
import { pruneImports, pruneScraperLogs } from "@/worker/retention";
import {
  formatZodIssues,
  importRequestSchema,
} from "@/lib/validation/import";

const QUEUE_TIMEOUT_MS = 2_000;
const QUEUE_UNAVAILABLE = "Очередь недоступна";
const DEFAULT_LIST_LIMIT = 20;
const MAX_LIST_LIMIT = 50;

interface NormalizedUrl {
  url: string;
  source: SourceName;
}

/**
 * GET /api/imports?limit=N — последние импорты (новые сверху) со счётчиками
 * элементов по статусам. limit: 20 по умолчанию, не больше 50.
 *
 * POST /api/imports - принять 1–5 URL и поставить импорт в очередь.
 *
 * DELETE /api/imports - ретеншн вручную (кнопка «Очистить историю»): удаляет
 * завершённые/проваленные импорты сверх IMPORT_RETENTION_COUNT (каскадом
 * элементы и кандидатов) и сырые ответы скраперов старше
 * IMPORT_LOG_RETENTION_DAYS. SeenImage и кэш Translation не затрагиваются.
 *
 * Скрапинг здесь не выполняется: создаются Import + ImportItem (status pending)
 * и задача BullMQ с jobId import-<id>. Обработка — задача воркера (этап 4).
 * Доступ только по HMAC-подписи (см. lib/internal-auth.ts).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const auth = await readSignedBody(request);
    if (!auth.ok) return auth.response;

    const limit = parseLimit(new URL(request.url).searchParams.get("limit"));
    const records = await listImports(limit);

    return NextResponse.json(serializeImportList(records), {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Ручной ретеншн: те же правила, что и у авто-уборки после импорта. */
export async function DELETE(request: Request): Promise<NextResponse> {
  try {
    const auth = await readSignedBody(request);
    if (!auth.ok) return auth.response;

    let deletedImports = 0;
    let deletedLogs = 0;
    try {
      deletedImports = await pruneImports();
      deletedLogs = await pruneScraperLogs();
    } catch (error) {
      throw new DatabaseError("Не удалось очистить историю импортов", {
        cause: error,
      });
    }

    logger.info(
      { deletedImports, deletedLogs },
      "Ретеншн выполнен вручную",
    );
    return NextResponse.json(
      { deletedImports, deletedLogs },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const auth = await readSignedBody(request);
    if (!auth.ok) return auth.response;

    await assertImportRateLimit();

    const payload = parseJsonBody(auth.body);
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

/** JSON из уже проверенного по подписи тела; пустое/битое тело — 400. */
function parseJsonBody(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new ValidationError("Тело запроса должно быть корректным JSON");
  }
}

function parseLimit(raw: string | null): number {
  if (raw === null) return DEFAULT_LIST_LIMIT;

  if (!/^\d+$/.test(raw)) {
    throw new ValidationError("limit должен быть положительным целым числом");
  }

  const limit = Number(raw);
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new ValidationError("limit должен быть положительным целым числом");
  }

  return Math.min(limit, MAX_LIST_LIMIT);
}

/** Не больше IMPORT_MAX_PER_HOUR импортов kind=import за последний час. */
async function assertImportRateLimit(): Promise<void> {
  const since = new Date(Date.now() - 60 * 60 * 1000);

  const count = await db.import.count({
    where: { kind: "import", createdAt: { gte: since } },
  });

  if (count >= env.IMPORT_MAX_PER_HOUR) {
    throw new RateLimitedError(
      `Не больше ${env.IMPORT_MAX_PER_HOUR} импортов в час. Попробуйте позже.`,
    );
  }
}

async function listImports(limit: number) {
  try {
    return await db.import.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      include: { items: { select: { status: true } } },
    });
  } catch (error) {
    throw new DatabaseError("Не удалось получить список импортов", {
      cause: error,
    });
  }
}

/**
 * Нормализует все URL и отклоняет дубликаты, которые стали одинаковыми
 * после удаления трекинг-параметров (например, разные utm_*).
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
        kind: "import",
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
