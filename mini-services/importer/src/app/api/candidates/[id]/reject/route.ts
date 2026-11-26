import { NextResponse } from "next/server";
import {
  DatabaseError,
  NotFoundError,
  ValidationError,
  errorResponse,
} from "@/lib/api/errors";
import { readSignedBody } from "@/lib/internal-auth";
import { db } from "@/lib/db";

/**
 * POST /api/candidates/[id]/reject — отклонить кандидата (этап 9).
 * Отклонённый кандидат больше не показывается в списке на выбор; запись
 * остаётся в БД для аудита и удаляется вместе с импортом (cascade).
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

    await db.imageCandidate.update({
      where: { id: candidateId },
      data: { status: "rejected", decidedAt: new Date() },
    });

    return NextResponse.json(
      { candidateId, status: "rejected" },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof DatabaseError) {
      return errorResponse(error);
    }
    return errorResponse(error);
  }
}
