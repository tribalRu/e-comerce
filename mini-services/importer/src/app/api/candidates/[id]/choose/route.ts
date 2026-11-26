import { NextResponse } from "next/server";
import {
  DatabaseError,
  NotFoundError,
  ValidationError,
  errorResponse,
} from "@/lib/api/errors";
import { readSignedBody } from "@/lib/internal-auth";
import { db } from "@/lib/db";
import { processImages } from "@/lib/images";
import type { NormalizedItem } from "@/lib/scrapers";
import { logger } from "@/lib/logger";

/**
 * POST /api/candidates/[id]/choose — принять кандидата (этап 9).
 *
 * Полный размер скачивается здесь и через обычный image pipeline
 * (download → convert → register → SeenImage) добавляется в галерею товара.
 * Дедуп по sha256 не даст задвоить фото, а лимит IMAGE_MAX_PER_ITEM
 * ограничивает галерею. Повторный choose того же кандидата — no-op.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const auth = await readSignedBody(request);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!/^\d+$/.test(id)) {
      throw new ValidationError("id кандидата должен быть положительным целым числом");
    }
    const candidateId = Number(id);

    const candidate = await db.imageCandidate.findUnique({ where: { id: candidateId } });
    if (!candidate) throw new NotFoundError();
    if (candidate.productId === null) {
      throw new ValidationError("Кандидат не привязан к товару");
    }
    if (candidate.status === "chosen") {
      return NextResponse.json(
        { candidateId, status: "chosen", registered: 0 },
        { headers: { "cache-control": "no-store" } },
      );
    }

    const item: NormalizedItem = {
      name: candidate.title,
      images: [{ url: candidate.sourceUrl }],
      sourceUrl: candidate.pageUrl,
      source: candidate.source,
    };

    const stats = await processImages(item, candidate.productId, {
      refreshOnly: false,
      trackSeen: true,
    });

    await db.imageCandidate.update({
      where: { id: candidateId },
      data: { status: "chosen", decidedAt: new Date() },
    });

    logger.info(
      {
        candidateId,
        productId: candidate.productId,
        registered: stats.registered,
        failed: stats.failed.length,
      },
      "Кандидат принят — фото добавлено в галерею",
    );

    return NextResponse.json(
      { candidateId, status: "chosen", registered: stats.registered },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof Error && error.name === "NotFoundError") {
      return errorResponse(new NotFoundError());
    }
    return errorResponse(error);
  }
}
