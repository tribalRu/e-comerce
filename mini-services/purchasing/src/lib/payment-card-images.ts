// Пользовательские картинки платёжных карт: хранение рядом с БД purchasing
// (или в PURCHASING_CARD_IMAGES_DIR). В БД хранится только имя файла.

import fs from "node:fs/promises";
import path from "node:path";
import { badRequest } from "@/lib/errors";

export const MAX_CARD_IMAGE_BYTES = 3 * 1024 * 1024;

const MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

export function paymentCardImagesDir(): string {
  if (process.env.PURCHASING_CARD_IMAGES_DIR) {
    return path.resolve(process.env.PURCHASING_CARD_IMAGES_DIR);
  }
  const rawUrl = process.env.PURCHASING_DATABASE_URL ?? "";
  const rawPath = rawUrl.replace(/^file:/, "").split("?")[0];
  const databasePath = rawPath
    ? path.resolve(rawPath)
    : path.resolve(process.cwd(), "purchasing.db");
  return path.join(path.dirname(databasePath), "payment-card-images");
}

function safeFilename(filename: string): string {
  return path.basename(filename).replace(/[^A-Za-z0-9._-]/g, "");
}

export function cardImageContentType(filename: string): string {
  const ext = path.extname(filename).slice(1).toLowerCase();
  return EXT_TO_MIME[ext] ?? "application/octet-stream";
}

export async function savePaymentCardImage(
  accountId: string,
  file: File,
): Promise<string> {
  const extension = MIME_TO_EXT[file.type];
  if (!extension) {
    throw badRequest("INVALID_IMAGE_TYPE", "Поддерживаются PNG, JPEG или WebP");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length === 0) throw badRequest("EMPTY_IMAGE", "Файл пустой");
  if (bytes.length > MAX_CARD_IMAGE_BYTES) {
    throw badRequest("IMAGE_TOO_LARGE", "Картинка больше 3 МБ");
  }
  const dir = paymentCardImagesDir();
  await fs.mkdir(dir, { recursive: true });
  const safeId = accountId.replace(/[^A-Za-z0-9_-]/g, "");
  const filename = `${safeId}-${Date.now()}.${extension}`;
  await fs.writeFile(path.join(dir, filename), bytes);
  return filename;
}

export async function readPaymentCardImage(
  filename: string,
): Promise<{ bytes: Buffer; contentType: string } | null> {
  const safe = safeFilename(filename);
  if (!safe) return null;
  try {
    const bytes = await fs.readFile(path.join(paymentCardImagesDir(), safe));
    return { bytes, contentType: cardImageContentType(safe) };
  } catch {
    return null;
  }
}

export async function deletePaymentCardImage(filename: string): Promise<void> {
  const safe = safeFilename(filename);
  if (!safe) return;
  try {
    await fs.rm(path.join(paymentCardImagesDir(), safe), { force: true });
  } catch {
    // файл уже удалён или недоступен — не ломаем операцию с БД
  }
}
