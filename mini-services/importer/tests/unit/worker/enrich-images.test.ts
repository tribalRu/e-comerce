import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Обогащение фото (этап 9) — `src/worker/enrich-images.ts`.
 *
 * Живой прогон показал дефект: для товара с mattel.com фолбек mattel.com искал
 * товар по имени, попадал на страницу коллекции и подставлял её фото (у
 * коллекции единственное изображение — логотип сайта) вместо фото товара.
 *
 * Проверяется: фолбек не ищет сам у себя, страница коллекции не становится
 * источником фото, страница товара — становится.
 */

const mocks = vi.hoisted(() => ({
  env: {
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    SCRAPER_MODE: "real" as "stub" | "real",
    STORAGE_DRIVER: "local",
    LOCAL_UPLOAD_DIR: "public/images/uploads",
    IMAGE_MAX_CANDIDATES_PER_ITEM: 10,
    IMAGE_ALLOW_PRIVATE_HOSTS: false,
    IMAGE_AUTO_MATCH_THRESHOLD: 0.55,
  },
  search: vi.fn(),
  searchYouLoveIt: vi.fn(),
  getScraper: vi.fn(),
  createMany: vi.fn(),
  updateMany: vi.fn(),
  downloadImage: vi.fn(),
  uploadImage: vi.fn(),
}));

vi.mock("../../../src/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/lib/env")>();
  return { ...actual, env: mocks.env };
});

vi.mock("../../../src/lib/scrapers/firecrawl", () => ({
  FirecrawlClient: class {
    search = mocks.search;
  },
}));

vi.mock("../../../src/lib/scrapers/youloveit", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../src/lib/scrapers/youloveit")>();
  return { ...actual, searchYouLoveIt: mocks.searchYouLoveIt };
});

vi.mock("../../../src/lib/scrapers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/lib/scrapers")>();
  return { ...actual, getScraper: mocks.getScraper };
});

vi.mock("../../../src/lib/db", () => ({
  db: { imageCandidate: { createMany: mocks.createMany, updateMany: mocks.updateMany } },
}));

vi.mock("../../../src/lib/images/downloader", () => ({
  downloadImage: mocks.downloadImage,
}));

vi.mock("../../../src/lib/storage", () => ({
  getStorage: () => ({ uploadImage: mocks.uploadImage }),
}));

import { enrichImages } from "../../../src/worker/enrich-images";

const MATTEL_PRODUCT_URL =
  "https://shop.mattel.com/products/barbie-deluxe-style-fashion-doll-jjn72";

function params(source = "mattel") {
  return {
    itemId: 143,
    productId: 75,
    itemUrl: MATTEL_PRODUCT_URL,
    source,
    name: "Barbie Deluxe Style Fashion Doll #12",
    brand: "Barbie",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.searchYouLoveIt.mockResolvedValue([]);
  mocks.createMany.mockResolvedValue({ count: 0 });
  mocks.getScraper.mockReturnValue({
    fetch: vi.fn(async () => ({
      name: "Barbie Deluxe Style Fashion Doll #12",
      images: [{ url: "https://images.mattel.net/photo1.jpg" }],
      sourceUrl: MATTEL_PRODUCT_URL,
      source: "mattel",
    })),
  });
});

describe("enrichImages: фолбек mattel.com", () => {
  it("для источника mattel фолбек mattel не запускается (фото берём со страницы товара)", async () => {
    const result = await enrichImages(params("mattel"));

    expect(mocks.search).not.toHaveBeenCalled();
    expect(result.autoItem).toBeNull();
    expect(result.warning).toBeTruthy();
  });

  it("страница коллекции не используется как источник фото", async () => {
    mocks.search.mockResolvedValue([
      {
        url: "https://shop.mattel.com/collections/barbie-deluxe-style",
        title: "Barbie Deluxe Style",
      },
    ]);

    const result = await enrichImages(params("amazon"));

    expect(mocks.getScraper).not.toHaveBeenCalled();
    expect(result.autoItem).toBeNull();
  });

  it("страница товара mattel даёт фото", async () => {
    mocks.search.mockResolvedValue([
      {
        url: "https://shop.mattel.com/products/barbie-deluxe-style-fashion-doll-jjn72",
        title: "Barbie Deluxe Style Fashion Doll #12 in Pink Denim Crop Top",
      },
    ]);

    const result = await enrichImages(params("amazon"));

    expect(result.autoItem?.images).toEqual([
      { url: "https://images.mattel.net/photo1.jpg" },
    ]);
    expect(result.autoSource).toBe("mattel");
  });

  it("превью кандидата сохраняется в previewPath строки БД", async () => {
    mocks.search.mockResolvedValue([
      {
        url: "https://shop.mattel.com/products/barbie-deluxe-style-fashion-doll-jjn72",
        title: "Barbie Deluxe Style Fashion Doll #12 in Pink Denim Crop Top",
      },
    ]);
    const sharp = (await import("sharp")).default;
    const png = await sharp({
      create: { width: 8, height: 8, channels: 3, background: { r: 200, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
    mocks.downloadImage.mockResolvedValue({
      buffer: png,
      contentType: "image/png",
      finalUrl: "https://images.mattel.net/photo1.jpg",
    });
    mocks.uploadImage.mockResolvedValue(undefined);
    mocks.updateMany.mockResolvedValue({ count: 1 });

    await enrichImages(params("amazon"));

    expect(mocks.uploadImage).toHaveBeenCalled();
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { previewPath: expect.stringMatching(/^candidates\//) },
      }),
    );
  });
});
