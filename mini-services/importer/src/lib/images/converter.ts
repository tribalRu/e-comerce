import sharp from "sharp";

/**
 * Конвертация изображения в WebP.
 *
 * sharp работает с одной картинкой за раз (память), поэтому processImages
 * вызывает convertToWebp последовательно. Небольшие иконки и спрайты
 * отбрасываются как нормальный пропуск, а не ошибка импорта.
 */

export const MIN_SHORT_SIDE = 200;
export const MAX_OUTPUT_SIDE = 1600;
export const WEBP_QUALITY = 80;
export const MAX_INPUT_PIXELS = 40_000_000;

// Ограничиваем кэш и потоки sharp: воркер обрабатывает картинки последовательно,
// а libvips не должен держать память после каждого товара.
sharp.cache(false);
sharp.concurrency(2);

export type ConversionRejectReason = "too_small" | "invalid_image";

export class ImageConversionError extends Error {
  readonly reason: ConversionRejectReason;

  constructor(reason: ConversionRejectReason, message: string) {
    super(message);
    this.name = "ImageConversionError";
    this.reason = reason;
  }
}

export interface ConvertedImage {
  buffer: Buffer;
  width: number;
  height: number;
}

export async function convertToWebp(input: Buffer): Promise<ConvertedImage> {
  try {
    const pipeline = sharp(input, {
      limitInputPixels: MAX_INPUT_PIXELS,
      animated: false,
      sequentialRead: true,
    }).rotate();

    const metadata = await pipeline.metadata();
    const { width, height } = orientedSize(metadata);

    if (width < MIN_SHORT_SIDE || height < MIN_SHORT_SIDE) {
      throw new ImageConversionError(
        "too_small",
        `изображение ${width}x${height} меньше ${MIN_SHORT_SIDE} px по короткой стороне`,
      );
    }

    const { data, info } = await pipeline
      .resize({
        width: MAX_OUTPUT_SIDE,
        height: MAX_OUTPUT_SIDE,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });

    return { buffer: data, width: info.width, height: info.height };
  } catch (error) {
    if (error instanceof ImageConversionError) throw error;

    throw new ImageConversionError(
      "invalid_image",
      error instanceof Error ? error.message : "не удалось разобрать изображение",
    );
  }
}

/** Размер с учётом EXIF-ориентации: у повёрнутых на 90° стороны меняются. */
function orientedSize(metadata: sharp.Metadata): { width: number; height: number } {
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;

  if (metadata.orientation !== undefined && metadata.orientation >= 5) {
    return { width: height, height: width };
  }

  return { width, height };
}
