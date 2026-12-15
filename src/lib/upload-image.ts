// Сохранение загруженного изображения в public/images/uploads.
//
// Общий код админской загрузки (/api/upload) и фото отзывов
// (/api/account/review-photo).
//
// Админская ветка (по умолчанию): PNG/JPEG/WebP обрабатываются sharp
// (длинная сторона > 1800 - ресайз, quality 85), GIF/AVIF пишутся как есть.
//
// Ветка пользовательских фото (webp: true): формат определяется по
// содержимому, а не по MIME из браузера; принимаются только настоящие
// PNG/JPEG/WebP, всё перекодируется sharp в WebP - посторонние байты
// (скрипт, архив, подделанный content-type) до хранилища не доходят.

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

// Форматы, которые sharp гарантированно декодирует и может перекодировать
const STRICT_FORMATS = ["png", "jpeg", "webp"];

export interface SavedImageOptions {
  /** Подкаталог внутри images/uploads (например, "reviews") */
  subdir?: string;
  /** Строгий режим для фото пользователей: проверка по содержимому, выход WebP */
  webp?: boolean;
}

export type SavedImage = { url: string } | { error: string; status: number };

function uploadsPath(subdir: string | undefined): string {
  return path.join(publicDir(), "images", "uploads", subdir ?? "");
}

/** Проверяет и сохраняет файл; возвращает публичный путь или ошибку для ответа. */
export async function saveUploadedImage(
  file: unknown,
  options: SavedImageOptions = {},
): Promise<SavedImage> {
  if (!(file instanceof File)) {
    return { error: "Файл не передан", status: 400 };
  }
  if (file.size === 0) {
    return { error: "Пустой файл", status: 400 };
  }
  if (file.size > MAX_UPLOAD_SIZE) {
    return { error: "Файл больше 8 МБ", status: 400 };
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const uploadsDir = uploadsPath(options.subdir);

  if (options.webp) {
    // Формат - по содержимому: MIME от клиента легко подделать
    let metadata;
    try {
      metadata = await sharp(bytes).metadata();
    } catch {
      return { error: "Файл не является изображением", status: 400 };
    }
    if (!STRICT_FORMATS.includes(metadata.format ?? "")) {
      return { error: "Поддерживаются форматы PNG, JPEG и WebP", status: 400 };
    }
    let output: Buffer;
    try {
      const image = sharp(bytes);
      const longestSide = Math.max(metadata.width ?? 0, metadata.height ?? 0);
      if (longestSide > MAX_SIDE) {
        image.resize({
          width: MAX_SIDE,
          height: MAX_SIDE,
          fit: "inside",
          withoutEnlargement: true,
        });
      }
      // Перекодирование в WebP отбрасывает метаданные и любые лишние байты
      output = await image.webp({ quality: 85 }).toBuffer();
    } catch (imageError) {
      console.error("saveUploadedImage: ошибка обработки изображения:", imageError);
      return { error: "Не удалось обработать изображение", status: 400 };
    }
    const filename = `${randomUUID()}.webp`;
    await mkdir(uploadsDir, { recursive: true });
    await writeFile(path.join(uploadsDir, filename), output);
    return { url: `/images/uploads${options.subdir ? `/${options.subdir}` : ""}/${filename}` };
  }

  // Админская загрузка: как раньше, по MIME
  const ext = MIME_TO_EXT[file.type];
  if (!ext) {
    return { error: "Поддерживаются форматы PNG, JPEG, WebP, AVIF и GIF", status: 400 };
  }
  const filename = `${randomUUID()}${ext}`;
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
