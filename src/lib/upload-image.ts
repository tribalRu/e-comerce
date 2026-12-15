// Сохранение загруженного изображения в public/images/uploads.
//
// Общий код админской загрузки (/api/upload) и фото отзывов
// (/api/account/review-photo). PNG/JPEG/WebP обрабатываются sharp
// (длинная сторона > 1800 - ресайз, quality 85), GIF/AVIF пишутся как есть.
// Имя файла: <uuid>.<ext>.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { publicDir } from "@/lib/public-dir";

export const MAX_UPLOAD_SIZE = 8 * 1024 * 1024;
const MAX_SIDE = 1800;

const MIME_TO_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/avif": ".avif",
  "image/gif": ".gif",
};

export type SavedImage = { url: string } | { error: string; status: number };

/** Проверяет и сохраняет файл; возвращает публичный путь или ошибку для ответа. */
export async function saveUploadedImage(file: unknown): Promise<SavedImage> {
  if (!(file instanceof File)) {
    return { error: "Файл не передан", status: 400 };
  }
  const ext = MIME_TO_EXT[file.type];
  if (!ext) {
    return { error: "Поддерживаются форматы PNG, JPEG, WebP, AVIF и GIF", status: 400 };
  }
  if (file.size === 0) {
    return { error: "Пустой файл", status: 400 };
  }
  if (file.size > MAX_UPLOAD_SIZE) {
    return { error: "Файл больше 8 МБ", status: 400 };
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const filename = `${randomUUID()}${ext}`;
  const uploadsDir = path.join(publicDir(), "images", "uploads");
  // Каталог создаётся при необходимости (первая загрузка)
  await mkdir(uploadsDir, { recursive: true });
  const filePath = path.join(uploadsDir, filename);

  if (
    file.type === "image/png" ||
    file.type === "image/jpeg" ||
    file.type === "image/webp"
  ) {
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
      console.error("saveUploadedImage: ошибка обработки изображения:", imageError);
      return { error: "Не удалось обработать изображение", status: 400 };
    }
    await writeFile(filePath, output);
  } else {
    // GIF/AVIF: записываем исходные байты без обработки
    await writeFile(filePath, bytes);
  }

  return { url: `/images/uploads/${filename}` };
}
