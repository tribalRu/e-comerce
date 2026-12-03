// POST /api/upload/brand — загрузка логотипа бренда для полосы брендов
// (админка, CMS). multipart/form-data, поле "file" (один файл). Поддерживаемые
// типы: PNG, JPEG, WebP, AVIF, GIF. Размер: 1 байт .. 8 МБ. PNG/JPEG/статичный
// WebP обрабатываются sharp (при длинной стороне > 400 — ресайз fit: "inside"
// без увеличения; JPEG/WebP — quality 85); GIF/AVIF и АНИМИРОВАННЫЙ WebP
// записываются как есть (перекодирование оставило бы только первый кадр
// анимации). Имя файла: <uuid>.<ext>, каталог public/images/brands.
// Ответ: 201 { url: "/images/brands/<uuid>.<ext>" } | 400 | 500.
// Логотип небольшой (высота на полосе ~28px), поэтому предельная сторона
// сильно меньше, чем у постеров баннеров (2400): 400 px.

import { NextResponse, type NextRequest } from "next/server";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { requireAdmin } from "@/lib/admin-auth";
import { publicDir } from "@/lib/public-dir";

// Максимальный размер загружаемого файла — 8 МБ
const MAX_FILE_SIZE = 8 * 1024 * 1024;

// Предельная длинная сторона логотипа (сверху — ресайз до 400 px)
const MAX_SIDE = 400;

// Соответствие MIME-типа расширению файла
const MIME_TO_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/avif": ".avif",
  "image/gif": ".gif",
};

export async function POST(request: NextRequest) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const form = await request.formData().catch(() => null);
    const file = form?.get("file");

    // Поле "file" обязательно и должно быть файлом
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Файл не передан" }, { status: 400 });
    }

    // Поддерживаем только графические форматы
    const ext = MIME_TO_EXT[file.type];
    if (!ext) {
      return NextResponse.json(
        { error: "Поддерживаются форматы PNG, JPEG, WebP, AVIF и GIF" },
        { status: 400 }
      );
    }

    // Размер: не пустой и не больше 8 МБ
    if (file.size === 0) {
      return NextResponse.json({ error: "Пустой файл" }, { status: 400 });
    }
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: "Файл больше 8 МБ" }, { status: 400 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());

    // Анимированный WebP (кадров > 1) нельзя перекодировать — sharp оставил бы
    // только первый кадр и анимация исчезла бы. Такой файл пишем как есть.
    let animatedWebp = false;
    if (file.type === "image/webp") {
      try {
        const metadata = await sharp(bytes).metadata();
        animatedWebp = (metadata.pages ?? 1) > 1;
      } catch {
        animatedWebp = false;
      }
    }

    const filename = `${randomUUID()}${ext}`;
    const brandsDir = path.join(publicDir(), "images", "brands");
    // Каталог создаётся при необходимости (первая загрузка логотипа)
    await mkdir(brandsDir, { recursive: true });
    const filePath = path.join(brandsDir, filename);

    if (
      file.type === "image/png" ||
      file.type === "image/jpeg" ||
      (file.type === "image/webp" && !animatedWebp)
    ) {
      // PNG/JPEG/WebP: метаданные → при длинной стороне > 400 уменьшаем,
      // затем перекодируем (JPEG/WebP — quality 85)
      let output: Buffer;
      try {
        const image = sharp(bytes);
        const metadata = await image.metadata();
        const longestSide = Math.max(metadata.width ?? 0, metadata.height ?? 0);
        if (longestSide > MAX_SIDE) {
          image.resize({
            width: MAX_SIDE,
            height: MAX_SIDE,
            fit: "inside",
            withoutEnlargement: true,
          });
        }
        if (file.type === "image/png") {
          output = await image.png().toBuffer();
        } else if (file.type === "image/jpeg") {
          output = await image.jpeg({ quality: 85 }).toBuffer();
        } else {
          output = await image.webp({ quality: 85 }).toBuffer();
        }
      } catch (imageError) {
        // Битый файл или другая ошибка обработки изображения
        console.error("POST /api/upload/brand: ошибка обработки изображения:", imageError);
        return NextResponse.json(
          { error: "Не удалось обработать изображение" },
          { status: 400 }
        );
      }
      await writeFile(filePath, output);
    } else {
      // GIF/AVIF/анимированный WebP: записываем исходные байты без обработки
      await writeFile(filePath, bytes);
    }

    return NextResponse.json({ url: `/images/brands/${filename}` }, { status: 201 });
  } catch (error) {
    console.error("POST /api/upload/brand:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
