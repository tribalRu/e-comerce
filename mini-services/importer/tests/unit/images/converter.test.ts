import { describe, expect, it } from "vitest";
import { convertToWebp, ImageConversionError } from "../../../src/lib/images/converter";
import { generateImages } from "../../helpers/image-gen";

describe("convertToWebp", () => {
  it("jpeg/png/webp → webp ≥200 px, сохраняет EXIF-размер", async () => {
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
});
