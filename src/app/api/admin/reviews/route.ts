// GET /api/admin/reviews - отзывы покупателей для модерации в админке.
// Только администратор. Параметры (все опциональны):
//   productIds=1,2   - только отзывы на эти товары
//   userIds=u1,u2    - только отзывы этих авторов (id из /api/admin/reviews/authors)
//   rating=1..5      - точная оценка
//   reported=1       - только отзывы с жалобами (0 - все)
//   page=1           - страница, limit=50 (1..100) - размер страницы
// Ответ: { items: AdminReview[], total } - total по фильтрам, новые выше.
// Кривые параметры - 400.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isAdminRequest } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { parseReviewPhotos } from "@/lib/reviews";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const MAX_FILTER_IDS = 200;

/** Целые положительные id из "1,2,3"; null - строка невалидна. */
function parseProductIds(raw: string | null): number[] | null {
  if (raw === null || raw.trim() === "") return [];
  const parts = raw.split(",").map((part) => part.trim());
  if (!parts.every((part) => /^\d+$/.test(part))) return null;
  const ids = parts.map((part) => Number.parseInt(part, 10));
  return ids.every((id) => id > 0) ? [...new Set(ids)] : null;
}

/** Строковые id из "u1,u2"; null - строка невалидна или ids слишком много. */
function parseUserIds(raw: string | null): string[] | null {
  if (raw === null || raw.trim() === "") return [];
  const ids = raw.split(",").map((part) => part.trim());
  if (!ids.every((id) => id.length > 0 && id.length <= 64)) return null;
  const unique = [...new Set(ids)];
  return unique.length > MAX_FILTER_IDS ? null : unique;
}

/** Целое в диапазоне; undefined - параметра нет; null - невалиден. */
function parseIntParam(raw: string | null, min: number, max: number): number | undefined | null {
  if (raw === null || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value >= min && value <= max ? value : null;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    if (!isAdminAllowed(request)) {
      return publicEdgeNotFound();
    }
    if (!isAdminRequest(request)) {
      return NextResponse.json(
        { error: "Требуется авторизация администратора" },
        { status: 401 },
      );
    }

    const params = request.nextUrl.searchParams;
    const productIds = parseProductIds(params.get("productIds"));
    const userIds = parseUserIds(params.get("userIds"));
    const rating = parseIntParam(params.get("rating"), 1, 5);
    const reportedParam = parseIntParam(params.get("reported"), 0, 1);
    const pageParam = parseIntParam(params.get("page"), 1, 1_000_000);
    const limitParam = parseIntParam(params.get("limit"), 1, MAX_LIMIT);

    if (
      productIds === null ||
      userIds === null ||
      rating === null ||
      reportedParam === null ||
      pageParam === null ||
      limitParam === null
    ) {
      return NextResponse.json({ error: "Некорректные параметры фильтра" }, { status: 400 });
    }
    const page = pageParam ?? 1;
    const limit = limitParam ?? DEFAULT_LIMIT;

    const where = {
      ...(productIds.length > 0 ? { productId: { in: productIds } } : {}),
      ...(userIds.length > 0 ? { userId: { in: userIds } } : {}),
      ...(rating !== undefined ? { rating } : {}),
      ...(reportedParam === 1 ? { reports: { some: {} } } : {}),
    };

    const [total, reviews] = await Promise.all([
      db.review.count({ where }),
      db.review.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          createdAt: true,
          rating: true,
          title: true,
          text: true,
          photos: true,
          user: { select: { name: true } },
          product: { select: { id: true, name: true, image: true } },
          _count: { select: { reports: true } },
        },
      }),
    ]);

    return NextResponse.json(
      {
        items: reviews.map((review) => ({
          id: review.id,
          createdAt: review.createdAt,
          rating: review.rating,
          title: review.title,
          text: review.text,
          photos: parseReviewPhotos(review.photos),
          author: review.user.name || "Покупатель",
          product: review.product,
          reportsCount: review._count.reports,
        })),
        total,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("GET /api/admin/reviews:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500 },
    );
  }
}
