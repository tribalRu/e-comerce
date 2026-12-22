// POST /api/products/[id]/reviews/[reviewId]/report - жалоба на отзыв.
// Тело: { reason?: "spam" | "offensive" | "off_topic" | "other" }.
// Одна жалоба на отзыв от человека: повтор → 409. Гостю выдаётся cookie km_voter.
// Жалобы разбираются в админке отзывов.

import { NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { isSameOrigin } from "@/lib/admin-auth";
import { setVoterCookie, voterKeyForWrite } from "@/lib/review-votes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const reportSchema = z.object({
  reason: z.enum(["spam", "offensive", "off_topic", "other"]).default("other"),
});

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

    const parsed = reportSchema.safeParse((await request.json().catch(() => null)) ?? {});
    if (!parsed.success) {
      return NextResponse.json({ error: "Некорректная причина жалобы" }, { status: 400 });
    }

    const { key, guestId } = await voterKeyForWrite(request);
    try {
      await db.reviewReport.create({
        data: { reviewId: parsedReviewId, reporterKey: key, reason: parsed.data.reason },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return NextResponse.json({ error: "Жалоба уже отправлена" }, { status: 409 });
      }
      throw error;
    }

    const response = NextResponse.json({ ok: true }, { status: 201 });
    if (guestId) setVoterCookie(response, request, guestId);
    return response;
  } catch (error) {
    console.error("POST /api/products/[id]/reviews/[reviewId]/report:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
