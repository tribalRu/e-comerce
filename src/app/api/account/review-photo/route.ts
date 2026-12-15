// POST /api/account/review-photo - фото к отзыву покупателя.
// multipart/form-data, поле "file". Нужна сессия; сохранение - общий
// saveUploadedImage (до 8 МБ, public/images/uploads).
// Ответ: 201 { url } | 400 { error } | 401 | 403.

import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { isSameOrigin } from "@/lib/admin-auth";
import { saveUploadedImage } from "@/lib/upload-image";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Запрос отклонён: неверный Origin" }, { status: 403 });
  }
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return NextResponse.json({ error: "Требуется вход" }, { status: 401 });

  try {
    const form = await request.formData().catch(() => null);
    // Строгий режим: только настоящие PNG/JPEG/WebP, на выходе WebP,
    // в отдельном подкаталоге reviews/
    const saved = await saveUploadedImage(form?.get("file"), {
      subdir: "reviews",
      webp: true,
    });
    if ("error" in saved) {
      return NextResponse.json({ error: saved.error }, { status: saved.status });
    }
    return NextResponse.json({ url: saved.url }, { status: 201 });
  } catch (error) {
    console.error("POST /api/account/review-photo:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
