// GET /images/<путь> — отдача файлов из public/images, появившихся ПОСЛЕ старта
// сервера (импорт товаров, загрузка фото в CMS).
//
// Почему нужен свой обработчик: Next 16 в production перечисляет public/ один
// раз при старте, поэтому файлы, добавленные позже, отдаются 404. Здесь диск
// читается на каждый запрос.
//
// Каталог: PUBLIC_DIR (в prod — /var/lib/catalog/public), иначе public/ рядом
// с приложением. Отдаются только файлы-изображения внутри images/.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { publicDir } from "@/lib/public-dir";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIME_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
};

// Сегмент пути: буквы, цифры, «._-»; первый символ — буква или цифра
// (отсекает «..», скрытые файлы и служебные имена).
const SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export async function GET(
  _request: Request,
  context: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  const { path: segments } = await context.params;

  if (!Array.isArray(segments) || segments.length === 0) return notFound();
  if (!segments.every((segment) => SEGMENT_PATTERN.test(segment))) return notFound();

  const base = path.join(publicDir(), "images");
  const filePath = path.join(base, ...segments);
  // Файл должен лежать внутри каталога images (защита от выхода наружу).
  if (!filePath.startsWith(base + path.sep)) return notFound();

  const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()];
  if (!contentType) return notFound();

  try {
    const bytes = await readFile(filePath);
    return new Response(bytes, {
      headers: {
        "content-type": contentType,
        "content-length": String(bytes.byteLength),
        // Имена файлов уникальны (uuid/sha256) — содержимое не меняется.
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return notFound();
  }
}

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
