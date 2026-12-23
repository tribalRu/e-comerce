// GET /api/products/[id]/reviews - отзывы товара для витрины.
// Ответ: { summary: { rating, count }, reviews: [...] } со средним рейтингом
// по всем отзывам и последними 100 текстами. У отзыва: фото, счётчики
// «полезно / не полезно», моя оценка (myVote) и отправлена ли мной жалоба.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { parseReviewPhotos } from "@/lib/reviews";
import { readVoterKey } from "@/lib/review-votes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  const productId = Number.parseInt(id, 10);
  if (!Number.isInteger(productId) || productId < 1) {
    return NextResponse.json({ error: "Некорректный id товара" }, { status: 400 });
  }

  const [aggregate, ratingCounts, recommendedYes, recommendedAnswered, reviews, voterKey] =
    await Promise.all([
      db.review.aggregate({
        where: { productId },
        _avg: { rating: true },
        _count: { _all: true },
      }),
      db.review.groupBy({
        by: ["rating"],
        where: { productId },
        _count: { _all: true },
      }),
      // Рекомендация спрашивается в форме отзыва; без ответов процент не показываем
      db.review.count({ where: { productId, recommended: true } }),
      db.review.count({ where: { productId, recommended: { not: null } } }),
      db.review.findMany({
        where: { productId },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          rating: true,
          title: true,
          text: true,
          photos: true,
          createdAt: true,
          user: { select: { name: true } },
        },
      }),
      readVoterKey(request),
    ]);

  const reviewIds = reviews.map((review) => review.id);
  const voteCounts =
    reviewIds.length > 0
      ? await db.reviewVote.groupBy({
          by: ["reviewId", "helpful"],
          where: { reviewId: { in: reviewIds } },
          _count: { _all: true },
        })
      : [];
  const myVotes =
    voterKey && reviewIds.length > 0
      ? await db.reviewVote.findMany({
          where: { reviewId: { in: reviewIds }, voterKey },
          select: { reviewId: true, helpful: true },
        })
      : [];
  const myReports =
    voterKey && reviewIds.length > 0
      ? await db.reviewReport.findMany({
          where: { reviewId: { in: reviewIds }, reporterKey: voterKey },
          select: { reviewId: true },
        })
      : [];

  const helpful = new Map<number, number>();
  const notHelpful = new Map<number, number>();
  for (const row of voteCounts) {
    (row.helpful ? helpful : notHelpful).set(row.reviewId, row._count._all);
  }
  const myVote = new Map(
    myVotes.map((vote) => [vote.reviewId, vote.helpful ? "helpful" : "not_helpful"]),
  );
  const reported = new Set(myReports.map((report) => report.reviewId));

  // Распределение оценок: индекс 0 - 1 звезда … 4 - 5 звёзд
  const distribution = [1, 2, 3, 4, 5].map(
    (rating) => ratingCounts.find((row) => row.rating === rating)?._count._all ?? 0,
  );
  const total = aggregate._count._all;
  const recommendPercent =
    recommendedAnswered > 0
      ? Math.round((recommendedYes / recommendedAnswered) * 100)
      : 0;

  return NextResponse.json(
    {
      summary: {
        rating: Math.round((aggregate._avg.rating ?? 0) * 10) / 10,
        count: total,
        distribution,
        recommendPercent,
        recommendCount: recommendedYes,
      },
      reviews: reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        title: review.title,
        text: review.text,
        photos: parseReviewPhotos(review.photos),
        createdAt: review.createdAt,
        author: review.user.name || "Покупатель",
        helpfulCount: helpful.get(review.id) ?? 0,
        notHelpfulCount: notHelpful.get(review.id) ?? 0,
        myVote: myVote.get(review.id) ?? null,
        myReported: reported.has(review.id),
        // Отзыв пишет только покупатель товара (проверка в /api/account/reviews)
        verified: true,
      })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
