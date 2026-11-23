import { randomUUID } from "node:crypto";
import sharp from "sharp";

export interface GeneratedImages {
  jpeg: Buffer;
  png: Buffer;
  webp: Buffer;
  icon: Buffer;
  exif: Buffer;
  animated: Buffer;
  gif: Buffer;
  big: Buffer;
  svg: Buffer;
  html: Buffer;
}

/** Фикстуры картинок: большие, валидные и сломанные одновременно. */
export async function generateImages(): Promise<GeneratedImages> {
  const jpeg = await sharp({ create: { width: 800, height: 800, channels: 3, background: "#cc2211" } })
    .jpeg({ quality: 90 })
    .toBuffer();
  const png = await sharp({ create: { width: 900, height: 700, channels: 4, background: "#22aa55" } })
    .png()
    .toBuffer();
  const webp = await sharp({ create: { width: 1000, height: 1000, channels: 3, background: "#2244cc" } })
    .webp({ quality: 90 })
    .toBuffer();
  const icon = await sharp({ create: { width: 100, height: 100, channels: 3, background: "#000000" } })
    .jpeg()
    .toBuffer();
  const exif = await sharp({ create: { width: 1200, height: 600, channels: 3, background: "#884400" } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();

  const animated = await makeAnimatedGif();
  const big = makeBigPng();
  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="red"/></svg>`,
  );
  const html = Buffer.from("<!doctype html><html><body>not an image</body></html>");

  return { jpeg, png, webp, icon, exif, animated, gif: animated, big, svg, html };
}

/** Первый кадр анимированного GIF (стандартный кадр через sharp). */
async function makeAnimatedGif(): Promise<Buffer> {
  const width = 320;
  const height = 240;
  const channels = 4;
  const frame = Buffer.alloc(width * height * channels);
  for (let i = 0; i < frame.length; i += 4) {
    frame[i] = 255;
    frame[i + 3] = 255;
  }
  return sharp(frame, { raw: { width, height, channels } }).gif({ loop: 0, delay: [100, 100] }).toBuffer();
}

/** Поддельный PNG больше 10 МБ: валидный заголовок + мусор. */
function makeBigPng(): Buffer {
  const head = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([head, Buffer.alloc(11 * 1024 * 1024, 0x41)]);
}

export function makeFileName(extension: string): string {
  return `test-${randomUUID().slice(0, 16)}.${extension}`;
}
