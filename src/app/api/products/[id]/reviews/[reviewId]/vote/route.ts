// POST /api/products/[id]/reviews/[reviewId]/vote - оценка отзыва.
// Тело: { helpful: boolean }. Один голос на отзыв, изменить нельзя:
// повтор → 409 с уже сохранённой оценкой. Гостю выдаётся cookie km_voter.
// Ответ: 201 { ok, myVote } | 400 | 403 | 404 | 409.

import { NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { isSameOrigin } from "@/lib/admin-auth";
import { setVoterCookie, voterKeyForWrite } from "@/lib/review-votes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const voteSchema = z.object({ helpful: z.boolean() });

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; reviewId: string }> },
): Promise<NextResponse> {
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ error: "Запрос отклонён: неверный Origin" }, { status: 403 });
    }

    const { id, reviewId } = await params;
    const productId = /^\d+$/.test(id) ? Number.parseInt(id, 10) : Number.NaN;
    const parsedReviewId = /^\d+$/.test(reviewId) ? Number.parseInt(reviewId, 10) : Number.NaN;
    if (!Number.isInteger(productId) || !Number.isInteger(parsedReviewId)) {
      return NextResponse.json({ error: "Отзыв не найден" }, { status: 404 });
    }

    const review = await db.review.findFirst({
      where: { id: parsedReviewId, productId },
      select: { id: true },
    });
    if (!review) {
      return NextResponse.json({ error: "Отзыв не найден" }, { status: 404 });
    }

    const parsed = voteSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Ожидается { helpful: boolean }" }, { status: 400 });
    }

    const { key, guestId } = await voterKeyForWrite(request);
    try {
      await db.reviewVote.create({
        data: { reviewId: parsedReviewId, voterKey: key, helpful: parsed.data.helpful },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const existing = await db.reviewVote.findUnique({
          where: { reviewId_voterKey: { reviewId: parsedReviewId, voterKey: key } },
          select: { helpful: true },
        });
        return NextResponse.json(
          {
            error: "Вы уже оценили этот отзыв",
            myVote: existing ? (existing.helpful ? "helpful" : "not_helpful") : null,
          },
          { status: 409 },
        );
      }
      throw error;
    }

    const response = NextResponse.json(
      { ok: true, myVote: parsed.data.helpful ? "helpful" : "not_helpful" },
      { status: 201 },
    );
    if (guestId) setVoterCookie(response, request, guestId);
    return response;
  } catch (error) {
    console.error("POST /api/products/[id]/reviews/[reviewId]/vote:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
