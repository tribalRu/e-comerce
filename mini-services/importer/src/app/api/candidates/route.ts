import { NextResponse } from "next/server";
import { z } from "zod";
import {
  DatabaseError,
  ValidationError,
  errorResponse,
} from "@/lib/api/errors";
import { readSignedBody } from "@/lib/internal-auth";
import { db } from "@/lib/db";
import { getStorage } from "@/lib/storage";

/**
 * GET /api/candidates?productId=N — кандидаты картинок товара (этап 9).
 *
 * Доступ только по HMAC-подписи (запросы идут через админский прокси сайта).
 * Превью отдаётся как data URL из хранилища: хотлинков нет, витрина эти
 * файлы не читает. Пустой список — не ошибка.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const querySchema = z.object({
  productId: z.coerce.number().int().positive(),
  // pending — на выбор; auto/chosen/rejected — прочие статусы
  status: z.enum(["pending", "auto", "chosen", "rejected"]).optional(),
});

const PREVIEW_LIMIT_BYTES = 512 * 1024;

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const auth = await readSignedBody(request);
    if (!auth.ok) return auth.response;

    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      productId: url.searchParams.get("productId") ?? undefined,
      ...(url.searchParams.get("status")
        ? { status: url.searchParams.get("status") }
        : {}),
    });
    if (!parsed.success) {
      throw new ValidationError("productId — обязательное положительное целое число");
    }

    const rows = await db.imageCandidate.findMany({
      where: {
        productId: parsed.data.productId,
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
      },
      orderBy: [{ score: "desc" }, { id: "asc" }],
      take: 100,
    });

    const storage = getStorage();
    const items = [];
    for (const row of rows) {
      items.push({
        id: row.id,
        itemId: row.itemId,
        productId: row.productId,
        pageUrl: row.pageUrl,
        title: row.title,
        sourceUrl: row.sourceUrl,
        score: row.score,
        status: row.status,
        source: row.source,
        preview: await readPreview(storage, row.previewPath),
      });
    }

    return NextResponse.json(
      { items },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

/** Превью как data URL; файл пропал/не генерировался — null. */
async function readPreview(
  storage: ReturnType<typeof getStorage>,
  key: string | null,
): Promise<string | null> {
  if (!key) return null;
  try {
    // Storage не умеет читать; локальный файл читаем напрямую, S3 — через fetch
    // публичного URL (сайт раздаёт /images/uploads/... в dev).
    const publicUrl = storage.getPublicImageUrl(key);
    if (publicUrl.startsWith("http")) {
      const response = await fetch(publicUrl, { signal: AbortSignal.timeout(3_000) });
      if (!response.ok) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      return toDataUrl(buffer);
    }
    // Локальное хранилище: читаем из LOCAL_UPLOAD_DIR, а не из public/
    // репозитория — в production файлы importer'а лежат в постоянном каталоге
    // (/var/lib/catalog/public/images/uploads), и repo-путь всегда пуст.
    const { readFile } = await import("node:fs/promises");
    const path = await import("node:path");
    const { env } = await import("@/lib/env");
    const { resolveFromRepoRoot } = await import("@/lib/paths");
    const buffer = await readFile(
      path.join(resolveFromRepoRoot(env.LOCAL_UPLOAD_DIR), key),
    );
    return toDataUrl(buffer);
  } catch {
    return null;
  }
}

function toDataUrl(buffer: Buffer): string | null {
  if (buffer.length === 0 || buffer.length > PREVIEW_LIMIT_BYTES) return null;
  return `data:image/webp;base64,${buffer.toString("base64")}`;
}
