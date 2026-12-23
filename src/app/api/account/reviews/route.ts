// Отзывы покупателя: что можно оценить и сохранение отзыва.
//
// GET  /api/account/reviews - купленные товары без отзыва и мои отзывы;
// POST /api/account/reviews - { productId, rating 1-5, title?, text?, photos? }
// (без текста - просто оценка товара).
//
// Отзыв можно оставить только на купленный товар и только один на товар.
// Покупки живут в сервисе orders: сайт спрашивает у него список купленных
// productId. Рейтинг товара пересчитывается из отзывов.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { isSameOrigin } from "@/lib/admin-auth";
import { fetchPurchasedProductIds, OrdersUnavailableError } from "@/lib/orders-client";
import { MAX_REVIEW_PHOTOS, REVIEW_PHOTO_PATH, parseReviewPhotos } from "@/lib/reviews";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const reviewSchema = z.object({
  productId: z.number().int().positive(),
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(120).optional(),
  // Пустой текст - оценка без отзыва (звёзды на странице «Оценить»)
  text: z.string().trim().max(4000).default(""),
  photos: z.array(z.string().trim().max(300)).max(MAX_REVIEW_PHOTOS).optional(),
  // Рекомендация товара: необязательный ответ из формы отзыва
  recommended: z.boolean().optional(),
});

async function currentUserId(request: Request): Promise<string | null> {
  const session = await auth.api.getSession({ headers: request.headers });
  return session?.user.id ?? null;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const userId = await currentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: "Требуется вход" }, { status: 401 });
  }

  let purchasedIds: number[];
  try {
    purchasedIds = await fetchPurchasedProductIds(userId);
  } catch (error) {
    if (error instanceof OrdersUnavailableError) {
      return NextResponse.json(
        { error: "Сервис заказов временно недоступен" },
        { status: 502 },
      );
    }
    throw error;
  }

  const [reviews, products] = await Promise.all([
    db.review.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: { product: { select: { id: true, name: true, slug: true, image: true } } },
    }),
    purchasedIds.length > 0
      ? db.product.findMany({
          where: { id: { in: purchasedIds } },
          select: { id: true, name: true, slug: true, image: true },
        })
      : Promise.resolve([]),
  ]);

  const reviewed = new Set(reviews.map((review) => review.productId));
  const pending = products.filter((product) => !reviewed.has(product.id));

  return NextResponse.json(
    {
      pending: [...pending.values()],
      reviews: reviews.map((review) => ({
        id: review.id,
        productId: review.productId,
        rating: review.rating,
        title: review.title,
        text: review.text,
        photos: parseReviewPhotos(review.photos),
        recommended: review.recommended,
        createdAt: review.createdAt,
        product: review.product,
      })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Запрос отклонён: неверный Origin" }, { status: 403 });
  }
  const userId = await currentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: "Требуется вход" }, { status: 401 });
  }

  const parsed = reviewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Ожидается { productId, rating 1-5, text?, photos? }" },
      { status: 400 },
    );
  }
  const { productId, rating, title, text, recommended } = parsed.data;
  const photos = [...new Set(parsed.data.photos ?? [])];
  if (photos.some((photo) => !REVIEW_PHOTO_PATH.test(photo))) {
    return NextResponse.json({ error: "Некорректный путь фото" }, { status: 400 });
  }

  const product = await db.product.findUnique({
    where: { id: productId },
    select: { id: true },
  });
  if (!product) {
    return NextResponse.json({ error: "Товар не найден" }, { status: 404 });
  }

  // Отзыв только о купленном товаре (покупки - в сервисе orders)
  let purchasedIds: number[];
  try {
    purchasedIds = await fetchPurchasedProductIds(userId);
  } catch (error) {
    if (error instanceof OrdersUnavailableError) {
      return NextResponse.json(
        { error: "Не удалось проверить покупку: сервис заказов недоступен" },
        { status: 502 },
      );
    }
    throw error;
  }
  if (!purchasedIds.includes(productId)) {
    return NextResponse.json(
      { error: "Отзыв можно оставить только на купленный товар" },
      { status: 403 },
    );
  }

  const existing = await db.review.findUnique({
    where: { userId_productId: { userId, productId } },
    select: { id: true },
  });

  // Повторная оценка/правка отзыва обновляет запись: звёзды и текст можно менять
  const review = await db.$transaction(async (tx) => {
    const saved = existing
      ? await tx.review.update({
          where: { id: existing.id },
          data: {
            rating,
            // Пустой текст при клике по звёздам не стирает написанный отзыв
            ...(title !== undefined ? { title } : {}),
            ...(text ? { text } : {}),
            ...(photos.length > 0 ? { photos: JSON.stringify(photos) } : {}),
            ...(recommended !== undefined ? { recommended } : {}),
          },
        })
      : await tx.review.create({
          data: {
            userId,
            productId,
            rating,
            title: title ?? "",
            text,
            photos: JSON.stringify(photos),
            recommended: recommended ?? null,
          },
        });
    // Витрина показывает средний рейтинг и число отзывов из Product
    const aggregate = await tx.review.aggregate({
      where: { productId },
      _avg: { rating: true },
      _count: { _all: true },
    });
    await tx.product.update({
      where: { id: productId },
      data: {
        rating: Math.round((aggregate._avg.rating ?? 0) * 10) / 10,
        reviewsCount: aggregate._count._all,
      },
    });
    return saved;
  });

  return NextResponse.json(
    { review: { ...review, photos } },
    { status: existing ? 200 : 201 },
  );
}
