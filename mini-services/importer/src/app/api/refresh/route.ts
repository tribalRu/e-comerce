import { NextResponse } from "next/server";
import {
  ConflictError,
  DatabaseError,
  QueueError,
  RateLimitedError,
  ValidationError,
  errorResponse,
} from "@/lib/api/errors";
import { readSignedBody } from "@/lib/internal-auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { enqueueImport, withTimeout } from "@/lib/queue";
import { detectSource, normalizeUrl } from "@/lib/sources";

/**
 * POST /api/refresh — обновить данные существующего товара из источника.
 *
 * Создаёт Import(kind=refresh) с одним ImportItem(productId) и ставит задачу
 * в очередь. Скрапинг и запись в каталог — в воркере. Доступ только по
 * HMAC-подписи. 409 — по товару уже есть незавершённый элемент; 429 — пауза
 * REFRESH_COOLDOWN_SECONDS ещё не прошла.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const QUEUE_TIMEOUT_MS = 2_000;

interface RefreshRequest {
  productId: number;
  sourceUrl: string;
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const auth = await readSignedBody(request);
    if (!auth.ok) return auth.response;

    const input = parseBody(auth.body);
    const source = detectSource(input.sourceUrl);
    await assertNoActiveRefresh(input.productId);
    await assertCooldown(input.productId);

    const created = await createRefreshImport(input, source);
    await enqueueOrFail(created.id);

    logger.info(
      {
        importId: created.id,
        productId: input.productId,
        source,
      },
      "Refresh создан и поставлен в очередь",
    );

    return NextResponse.json(
      { importId: created.id },
      { status: 201, headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

function parseBody(raw: string): RefreshRequest {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ValidationError("Тело запроса должно быть корректным JSON");
  }

  if (typeof json !== "object" || json === null) {
    throw new ValidationError("Ожидается объект { productId, sourceUrl }");
  }

  const { productId, sourceUrl } = json as {
    productId?: unknown;
    sourceUrl?: unknown;
  };

  if (
    typeof productId !== "number" ||
    !Number.isInteger(productId) ||
    productId < 1
  ) {
    throw new ValidationError("productId должен быть положительным целым числом");
  }

  if (typeof sourceUrl !== "string" || sourceUrl.trim() === "") {
    throw new ValidationError("sourceUrl обязателен");
  }

  if (sourceUrl.includes("#")) {
    throw new ValidationError("sourceUrl не должен содержать фрагмент #");
  }

  const source = detectSource(sourceUrl);

  return {
    productId,
    sourceUrl: normalizeUrl(sourceUrl, source),
  };
}

/** 409: по товару уже есть refresh/pending в работе. */
async function assertNoActiveRefresh(productId: number): Promise<void> {
  const active = await db.importItem.findFirst({
    where: { productId, status: { in: ["pending", "processing"] } },
    select: { id: true },
  });

  if (active) {
    throw new ConflictError("Обновление этого товара уже выполняется");
  }
}

/** 429: прошло меньше REFRESH_COOLDOWN_SECONDS с последнего refresh. */
async function assertCooldown(productId: number): Promise<void> {
  const cooldownMs = env.REFRESH_COOLDOWN_SECONDS * 1000;
  if (cooldownMs <= 0) return;

  const last = await db.importItem.findFirst({
    where: { productId, import: { kind: "refresh" } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });

  if (!last) return;

  const elapsed = Date.now() - last.createdAt.getTime();
  if (elapsed < cooldownMs) {
    const wait = Math.ceil((cooldownMs - elapsed) / 1000);
    throw new RateLimitedError(
      `Обновление доступно через ${wait} с (пауза ${env.REFRESH_COOLDOWN_SECONDS} с)`,
    );
  }
}

async function createRefreshImport(
  input: RefreshRequest,
  source: string,
): Promise<{ id: number }> {
  try {
    return await db.import.create({
      data: {
        status: "pending",
        kind: "refresh",
        totalItems: 1,
        items: {
          create: {
            url: input.sourceUrl,
            source,
            productId: input.productId,
            status: "pending",
          },
        },
      },
      select: { id: true },
    });
  } catch (error) {
    throw new DatabaseError("Не удалось создать refresh", { cause: error });
  }
}

async function enqueueOrFail(importId: number): Promise<void> {
  try {
    await withTimeout(
      enqueueImport(importId),
      QUEUE_TIMEOUT_MS,
      "Очередь не ответила вовремя",
    );
  } catch (error) {
    await db.$transaction([
      db.import.update({
        where: { id: importId },
        data: { status: "failed" },
      }),
      db.importItem.updateMany({
        where: { importId },
        data: { status: "failed", error: "Очередь недоступна" },
      }),
    ]).catch((updateError) => {
      logger.error(
        { err: updateError, importId },
        "Не удалось пометить refresh как failed после ошибки очереди",
      );
    });

    throw new QueueError("Не удалось поставить refresh в очередь", {
      cause: error,
    });
  }
}
