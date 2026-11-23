import fs from "node:fs/promises";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { convertToWebp, ImageConversionError } from "../../../src/lib/images/converter";
import { generateImages } from "../../helpers/image-gen";

describe("convertToWebp", () => {
  it("jpeg/png/webp/exif → webp, короткая сторона >= 200, формат WEBP", async () => {
    const images = await generateImages();
    for (const input of [images.jpeg, images.png, images.webp, images.exif]) {
      const converted = await convertToWebp(input);
      expect(converted.buffer.slice(0, 4).toString("hex")).toBe("52494646"); // RIFF
      expect(converted.buffer.slice(8, 12).toString("ascii")).toBe("WEBP");
      expect(converted.width).toBeGreaterThanOrEqual(200);
      expect(converted.height).toBeGreaterThanOrEqual(200);
    }
  });

  it("animated gif → первый кадр как обычное изображение", async () => {
    const images = await generateImages();
    const converted = await convertToWebp(images.animated);
    expect(converted.width).toBe(320);
    expect(converted.height).toBe(240);
  });

  it("иконки меньше 200 px по короткой стороне → too_small", async () => {
    const images = await generateImages();
    const error = await convertToWebp(images.icon).catch((caught) => caught);
    expect(error).toBeInstanceOf(ImageConversionError);
    expect((error as ImageConversionError).reason).toBe("too_small");
  });

  it("не-изображение → invalid_image", async () => {
    const images = await generateImages();
    const error = await convertToWebp(images.html).catch((caught) => caught);
    expect(error).toBeInstanceOf(ImageConversionError);
    expect((error as ImageConversionError).reason).toBe("invalid_image");
  });

  it("EXIF orientation 6 — поворот даёт 600x1200", async () => {
    const images = await generateImages();
    const converted = await convertToWebp(images.exif);
    expect(converted.width).toBe(600);
    expect(converted.height).toBe(1200);
  });

  it("поворотом EXIF портретное изображение → too_small", async () => {
    const flat = await sharp({ create: { width: 550, height: 120, channels: 3, background: "#112233" } }).jpeg().toBuffer();
    const portrait = await sharp(flat).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const error = await convertToWebp(portrait).catch((caught) => caught);
    expect(error).toBeInstanceOf(ImageConversionError);
    expect((error as ImageConversionError).reason).toBe("too_small");
  });

  it("изображение < 1600px не увеличивается", async () => {
    const images = await generateImages();
    const converted = await convertToWebp(images.jpeg);
    expect(converted.width).toBe(800);
    expect(converted.height).toBe(800);
  });

  it("пустой буфер → invalid_image", async () => {
    const error = await convertToWebp(Buffer.alloc(0)).catch((caught) => caught);
    expect(error).toBeInstanceOf(ImageConversionError);
    expect((error as ImageConversionError).reason).toBe("invalid_image");
  });

  it("обрезка к 1600px: огромное изображение не превышает MAX_OUTPUT_SIDE", async () => {
    const huge = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#123456" } })
      .png()
      .toBuffer();
    const converted = await convertToWebp(huge);
    expect(converted.width).toBeLessThanOrEqual(1600);
    expect(converted.height).toBeLessThanOrEqual(1600);
  });

  it("сбой парсинга → invalid_image", async () => {
    const error = await convertToWebp("not an image" as unknown as Buffer).catch((caught) => caught);
    expect(error).toBeInstanceOf(ImageConversionError);
    expect((error as ImageConversionError).reason).toBe("invalid_image");
  });
});

describe("convertToWebp — случайные дополнительные ветки", () => {
  it("jpeg с поворотом orientation 2 (без ветки масштабирования) → обычная конвертация", async () => {
    const flat = await sharp({ create: { width: 500, height: 300, channels: 3, background: "#102030" } }).jpeg().toBuffer();
    const rotated = await sharp(flat).withMetadata({ orientation: 2 }).jpeg().toBuffer();
    const converted = await convertToWebp(rotated);
    expect(converted.width).toBeGreaterThan(0);
  });

  it("webp в качестве входа — принято", async () => {
    const images = await generateImages();
    const converted = await convertToWebp(images.webp);
    expect(converted.buffer.slice(8, 12).toString("ascii")).toBe("WEBP");
  });
});
