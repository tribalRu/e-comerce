// DELETE /api/admin/reviews/[id] - безвозвратное удаление отзыва.
// Удаляется запись Review и файлы её фото из public/images/uploads/reviews.
// Ответ: { ok: true } | 404 | 401 | 403.

import { NextResponse, type NextRequest } from "next/server";
import { unlink } from "node:fs/promises";
import path from "node:path";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { REVIEW_PHOTO_PATH, parseReviewPhotos } from "@/lib/reviews";
import { publicDir } from "@/lib/public-dir";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    if (!isAdminAllowed(request)) {
      return publicEdgeNotFound();
    }
    const denied = requireAdmin(request);
    if (denied) {
      return denied;
    }

    const { id } = await params;
    const reviewId = /^\d+$/.test(id) ? Number.parseInt(id, 10) : Number.NaN;
    if (!Number.isInteger(reviewId) || reviewId < 1) {
      return NextResponse.json({ error: "Отзыв не найден" }, { status: 404 });
    }

    const review = await db.review.findUnique({
      where: { id: reviewId },
      select: { photos: true },
    });
    if (!review) {
      return NextResponse.json({ error: "Отзыв не найден" }, { status: 404 });
    }

    await db.review.delete({ where: { id: reviewId } });

    // Фото удаляем после записи в БД: отзыв уже не восстановить, а осиротевший
    // файл безопаснее потерянного. Ошибка удаления файла не ломает ответ.
    const reviewsDir = path.join(publicDir(), "images", "uploads", "reviews");
    for (const photo of parseReviewPhotos(review.photos)) {
      if (!REVIEW_PHOTO_PATH.test(photo)) continue;
      try {
        await unlink(path.join(reviewsDir, path.basename(photo)));
      } catch {
        // файла уже нет - не мешаем удалению отзыва
      }
    }

    return NextResponse.json(
      { ok: true },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("DELETE /api/admin/reviews/[id]:", error);
    return NextResponse.json(
      { error: "Внутренняя ошибка сервера" },
      { status: 500 },
    );
  }
}
