import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { pingRedis } from "@/lib/queue";
import { getStorage } from "@/lib/storage";

/**
 * GET /api/health — проверка инфраструктуры модуля импорта:
 * собственная SQLite-БД importer, Redis (очередь BullMQ) и хранилище изображений.
 *
 * 200 — все проверки прошли, 503 — хотя бы одна упала. Ответ не содержит
 * секретов: сообщения об ошибках очищаются от учётных данных в URL.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface CheckResult {
  status: "ok" | "error";
  latencyMs: number;
  error?: string;
}

async function runCheck(name: string, check: () => Promise<void>): Promise<CheckResult> {
  const startedAt = performance.now();

  try {
    await check();
    return { status: "ok", latencyMs: Math.round(performance.now() - startedAt) };
  } catch (error) {
    const message = sanitizeError(error);
    logger.warn({ check: name, error: message }, "Healthcheck: проверка не пройдена");
    return {
      status: "error",
      latencyMs: Math.round(performance.now() - startedAt),
      error: message,
    };
  }
}

export async function GET(): Promise<NextResponse> {
  const [sqlite, redis, storage] = await Promise.all([
    runCheck("sqlite", async () => {
      await db.$queryRaw`SELECT 1`;
    }),
    runCheck("redis", () => pingRedis()),
    runCheck("storage", () => getStorage().ping()),
  ]);

  const healthy = [sqlite, redis, storage].every((check) => check.status === "ok");

  return NextResponse.json(
    {
      status: healthy ? "ok" : "error",
      service: "importer",
      checks: { sqlite, redis, storage },
      timestamp: new Date().toISOString(),
    },
    {
      status: healthy ? 200 : 503,
      headers: { "cache-control": "no-store" },
    },
  );
}

function sanitizeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);

  // Прячем user:password@ в URL (например, в строке подключения Redis).
  return message.replace(/(\/\/)[^@/\s]+@/g, "$1***@");
}
