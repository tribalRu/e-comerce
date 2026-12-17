// Коллаж из картинок позиций заказа: одно фото вместо нескольких.
// Telegram показывает одну картинку на сообщение, а альбом не подписывает
// каждую позицию — сетка решает и то, и другое, и помещается в подпись к фото.

import sharp from "sharp";

const CELL = 240;
const GAP = 8;
const MAX_IMAGES = 9;

async function fetchImage(url: string): Promise<Buffer | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "";
    if (!type.startsWith("image/")) return null;
    return Buffer.from(await response.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Собрать JPEG-коллаж из картинок по URL (до 9, дубликаты убираются).
 * Недоступные картинки пропускаются; если не осталось ни одной — null
 * (вызывающий отправит текстовое уведомление).
 */
export async function collageFromImages(urls: string[]): Promise<Uint8Array | null> {
  const unique = [...new Set(urls)].slice(0, MAX_IMAGES);
  const fetched = await Promise.allSettled(unique.map(fetchImage));
  const buffers = fetched.flatMap((result) =>
    result.status === "fulfilled" && result.value ? [result.value] : [],
  );
  if (buffers.length === 0) return null;

  const resized = await Promise.allSettled(
    buffers.map((buffer) => sharp(buffer).resize(CELL, CELL, { fit: "cover" }).jpeg().toBuffer()),
  );
  const cells = resized.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  if (cells.length === 0) return null;

  const columns = Math.min(3, cells.length);
  const rows = Math.ceil(cells.length / columns);
  const width = columns * CELL + (columns - 1) * GAP;
  const height = rows * CELL + (rows - 1) * GAP;

  return sharp({
    create: { width, height, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .composite(
      cells.map((input, index) => ({
        input,
        left: (index % columns) * (CELL + GAP),
        top: Math.floor(index / columns) * (CELL + GAP),
      })),
    )
    .jpeg({ quality: 80 })
    .toBuffer();
}
