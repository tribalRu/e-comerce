// Разовый бэкфилл превью кандидатов фото: у строк с previewPath = null
// скачивает sourceUrl, сжимает до 320px webp, кладёт в хранилище и сохраняет
// путь. Идемпотентно: повторный запуск берёт только пустые строки.
//
// Запуск (после деплоя, с env importer'а):
//   cd mini-services/importer && bun scripts/backfill-previews.ts

import { db } from "../src/lib/db";
import { env } from "../src/lib/env";
import { downloadImage } from "../src/lib/images/downloader";
import { logger } from "../src/lib/logger";
import { getStorage } from "../src/lib/storage";

const sharp = (await import("sharp")).default;

const rows = await db.imageCandidate.findMany({
  where: { previewPath: null },
  select: { id: true, sourceUrl: true },
});

let filled = 0;
for (const row of rows) {
  try {
    const downloaded = await downloadImage(row.sourceUrl, {
      referer: new URL(row.sourceUrl).origin,
      allowPrivateHosts: env.IMAGE_ALLOW_PRIVATE_HOSTS,
    });
    const preview = await sharp(downloaded.buffer)
      .resize({ width: 320, height: 320, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 70 })
      .toBuffer();
    const key = `candidates/backfill-${row.id}.webp`;
    await getStorage().uploadImage(preview, key, "image/webp");
    await db.imageCandidate.update({ where: { id: row.id }, data: { previewPath: key } });
    filled += 1;
  } catch (error) {
    logger.warn(
      { id: row.id, reason: error instanceof Error ? error.message : "unknown" },
      "Превью не заполнено",
    );
  }
}

console.log(`Заполнено превью: ${filled} из ${rows.length}`);
