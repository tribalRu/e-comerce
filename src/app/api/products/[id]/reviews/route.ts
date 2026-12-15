// GET /api/products/[id]/reviews - отзывы товара для витрины.
// Ответ: { summary: { rating, count }, reviews: [...] } со средним рейтингом
// по всем отзывам и последними 100 текстами. Фото - массив путей.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { parseReviewPhotos } from "@/lib/reviews";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  const productId = Number.parseInt(id, 10);
  if (!Number.isInteger(productId) || productId < 1) {
    return NextResponse.json({ error: "Некорректный id товара" }, { status: 400 });
  }

  const [aggregate, reviews] = await Promise.all([
    db.review.aggregate({
      where: { productId },
      _avg: { rating: true },
      _count: { _all: true },
    }),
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
  ]);

  return NextResponse.json(
    {
      summary: {
        rating: Math.round((aggregate._avg.rating ?? 0) * 10) / 10,
        count: aggregate._count._all,
      },
      reviews: reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        title: review.title,
        text: review.text,
        photos: parseReviewPhotos(review.photos),
        createdAt: review.createdAt,
        author: review.user.name || "Покупатель",
      })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
