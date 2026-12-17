import http from "node:http";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { collageFromImages } from "@/lib/telegram-collage";

// Локальный сервер с PNG-заглушками: сетевой guard тестов разрешает localhost
async function servePng(): Promise<{ url: string; close: () => void }> {
  const png = await sharp({
    create: { width: 100, height: 100, channels: 3, background: { r: 255, g: 0, b: 0 } },
  })
    .png()
    .toBuffer();
  const server = http.createServer((_request, response) => {
    response.setHeader("content-type", "image/png");
    response.end(png);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/photo.png`, close: () => server.close() };
}

describe("telegram-collage", () => {
  it("без картинок → null", async () => {
    expect(await collageFromImages([])).toBeNull();
  });

  it("недоступные картинки → null (уйдёт текстовое уведомление)", async () => {
    expect(await collageFromImages(["http://127.0.0.1:41998/missing.png"])).toBeNull();
  });

  it("собирает JPEG-коллаж: две картинки в ряд ячеек 240×240", async () => {
    const image = await servePng();
    try {
      const result = await collageFromImages([`${image.url}?a`, `${image.url}?b`]);
      expect(result).not.toBeNull();
      const meta = await sharp(result as Uint8Array).metadata();
      expect(meta.format).toBe("jpeg");
      expect(meta.width).toBe(240 * 2 + 8);
      expect(meta.height).toBe(240);
    } finally {
      image.close();
    }
  });
});
