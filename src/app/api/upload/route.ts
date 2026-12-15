// POST /api/upload — загрузка фото товара (менеджер фотографий CMS).
// multipart/form-data, поле "file". Проверка и сохранение - saveUploadedImage
// (PNG, JPEG, WebP, AVIF, GIF; до 8 МБ; public/images/uploads).
// Ответ: 201 { url: "/images/uploads/<uuid>.<ext>" } | 400 { error } | 500.

import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { saveUploadedImage } from "@/lib/upload-image";

export async function POST(request: NextRequest) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const form = await request.formData().catch(() => null);
    const saved = await saveUploadedImage(form?.get("file"));
    if ("error" in saved) {
      return NextResponse.json({ error: saved.error }, { status: saved.status });
    }
    return NextResponse.json({ url: saved.url }, { status: 201 });
  } catch (error) {
    console.error("POST /api/upload:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
