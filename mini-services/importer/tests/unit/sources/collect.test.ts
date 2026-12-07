import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Сбор одного источника по ссылке: текст + уже загруженные фото.
 *
 * Сеть не используется: скраперы, разбор статьи и обработка картинок
 * подменены заглушками. Настоящими остаются только чистые функции
 * определения источника и нормализации ссылки.
 */

const getScraper = vi.hoisted(() => vi.fn());
vi.mock("../../../src/lib/scrapers", () => ({ getScraper }));

const processImages = vi.hoisted(() => vi.fn());
vi.mock("../../../src/lib/images", () => ({ processImages }));

const fetchToybytoyArticle = vi.hoisted(() => vi.fn());
vi.mock("../../../src/lib/scrapers/toybytoy", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/lib/scrapers/toybytoy")>();
  return { ...actual, fetchToybytoyArticle };
});

import { ScraperError } from "../../../src/lib/scrapers/base";
import {
  isToybytoyArticleUrl,
} from "../../../src/lib/scrapers/toybytoy";
import { collectSource, detectCollectSource } from "../../../src/lib/sources/collect";

const AMAZON_URL = "https://www.amazon.com/dp/B0ABC12345";
const TOYBYTOY_URL = "https://www.toybytoy.com/doll/Barbie-Atelier-2";

beforeEach(() => {
  getScraper.mockReset();
  processImages.mockReset();
  fetchToybytoyArticle.mockReset();
});

describe("detectCollectSource", () => {
  it("toybytoy.com → toybytoy", () => {
    expect(detectCollectSource(TOYBYTOY_URL)).toBe("toybytoy");
    expect(detectCollectSource("https://toybytoy.com/doll/x")).toBe("toybytoy");
  });

  it("amazon.com → amazon", () => {
    expect(detectCollectSource(AMAZON_URL)).toBe("amazon");
  });

  it("неизвестный домен → null", () => {
    expect(detectCollectSource("https://example.com/x")).toBeNull();
    expect(detectCollectSource("не ссылка")).toBeNull();
  });
});

describe("collectSource", () => {
  it("неизвестный домен → status error, скраперы не вызываются", async () => {
    const result = await collectSource("https://example.com/x", 1);

    expect(result.status).toBe("error");
    expect(result.source).toBe("unknown");
    expect(result.error).toContain("не поддерживается");
    expect(result.photos).toEqual([]);
    expect(getScraper).not.toHaveBeenCalled();
  });

  it("непарсимый URL → текст ошибки без исходной строки", async () => {
    const result = await collectSource("не ссылка?tag=secret", 1);

    expect(result.status).toBe("error");
    expect(result.error).toBe("Источник не поддерживается: некорректный URL");
    expect(result.error).not.toContain("secret");
  });

  it("неизвестный домен с query → в тексте ошибки только хост", async () => {
    const result = await collectSource("https://example.com/x?tag=secret", 1);

    expect(result.status).toBe("error");
    expect(result.error).toContain("example.com");
    expect(result.error).not.toContain("secret");
  });

  it("toybytoy: заголовок и текст, фото пустые", async () => {
    fetchToybytoyArticle.mockResolvedValue({ title: "T", description: "D" });

    const result = await collectSource(TOYBYTOY_URL, 1);

    expect(result).toMatchObject({
      source: "toybytoy",
      url: TOYBYTOY_URL,
      status: "ok",
      name: "T",
      description: "D",
      photos: [],
    });
    expect(fetchToybytoyArticle).toHaveBeenCalledWith(TOYBYTOY_URL);
    expect(getScraper).not.toHaveBeenCalled();
  });

  it("toybytoy без www: хост нормализуется на www", async () => {
    fetchToybytoyArticle.mockResolvedValue({ title: "T", description: "D" });

    const result = await collectSource("https://toybytoy.com/doll/x", 1);

    expect(fetchToybytoyArticle).toHaveBeenCalledWith(
      "https://www.toybytoy.com/doll/x",
    );
    expect(result).toMatchObject({ source: "toybytoy", status: "ok" });
  });

  it("toybytoy без www: схема https и query сохраняются", async () => {
    fetchToybytoyArticle.mockResolvedValue({ title: "T", description: "D" });

    await collectSource("http://toybytoy.com/doll/x?page=2", 1);

    expect(fetchToybytoyArticle).toHaveBeenCalledWith(
      "https://www.toybytoy.com/doll/x?page=2",
    );
  });

  it("ссылка на другой раздел не нормализуется — allowlist-ошибка прежняя", async () => {
    fetchToybytoyArticle.mockResolvedValue({ title: "T", description: "D" });

    await collectSource("https://toybytoy.com/lexicon/x", 1);

    const callUrl = fetchToybytoyArticle.mock.calls[0][0] as string;
    expect(callUrl).toBe("https://toybytoy.com/lexicon/x");
    expect(isToybytoyArticleUrl(callUrl)).toBe(false);
  });

  it("amazon: имя и описание источника + уже загруженные фото", async () => {
    const item = {
      name: "Barbie Atelier",
      description: "Кукла",
      images: [],
      sourceUrl: AMAZON_URL,
      source: "amazon",
    };
    getScraper.mockReturnValue({ fetch: vi.fn().mockResolvedValue(item) });
    const registered: unknown[] = [];
    processImages.mockImplementation(async (_item, _productId, options) => {
      // Фото обработаны — пайплайн зовёт register: в каталог сайта он не пишет.
      registered.push(await options.register(42, []));
      return {
        accepted: 1,
        files: [
          {
            url: "https://files.example/x.webp",
            sha256: "abc",
            sourceUrl: "https://img.example/x.jpg",
          },
        ],
      };
    });

    const result = await collectSource(AMAZON_URL, 42);

    expect(result).toMatchObject({
      source: "amazon",
      url: AMAZON_URL,
      status: "ok",
      name: "Barbie Atelier",
      description: "Кукла",
    });
    expect(result.photos).toEqual([
      {
        url: "https://files.example/x.webp",
        sha256: "abc",
        sourceUrl: "https://img.example/x.jpg",
      },
    ]);
    expect(processImages).toHaveBeenCalledWith(
      item,
      42,
      expect.objectContaining({ trackSeen: false }),
    );
    expect(registered).toEqual([{ productId: 42, created: 0, image: "" }]);
  });

  it("ошибка скрапера → status error", async () => {
    getScraper.mockReturnValue({
      fetch: vi.fn().mockRejectedValue(new ScraperError("страница не найдена")),
    });

    const result = await collectSource(AMAZON_URL, 1);

    expect(result.status).toBe("error");
    expect(result.error).toBe("страница не найдена");
    expect(result.photos).toEqual([]);
  });

  it("ссылка amazon без ASIN → status error с сообщением валидации", async () => {
    const result = await collectSource("https://www.amazon.com/some/path", 1);

    expect(result.status).toBe("error");
    expect(result.error).toContain("ASIN");
    expect(result.photos).toEqual([]);
    expect(getScraper).not.toHaveBeenCalled();
  });
  it("линейка YouLoveIt: по варианту на куклу, первый остаётся основным", async () => {
    const YL_URL = "https://www.youloveit.com/dolls/x.html";
    const base = { images: [], sourceUrl: YL_URL, source: "youloveit" };
    getScraper.mockReturnValue({
      fetch: vi.fn(),
      fetchMany: vi
        .fn()
        .mockResolvedValue([{ ...base, name: "He-Man" }, { ...base, name: "Teela" }]),
    });
    processImages
      .mockResolvedValueOnce({ files: [{ url: "https://files.example/he.webp", sha256: "a", sourceUrl: "https://img.example/he.jpg" }] })
      .mockResolvedValueOnce({ files: [{ url: "https://files.example/te.webp", sha256: "b", sourceUrl: "https://img.example/te.jpg" }] });

    const result = await collectSource(YL_URL, 1);

    expect(result.name).toBe("He-Man");
    expect(result.variants?.map((variant) => variant.name)).toEqual(["He-Man", "Teela"]);
    expect(result.variants?.[1]?.photos).toEqual([
      { url: "https://files.example/te.webp", sha256: "b", sourceUrl: "https://img.example/te.jpg" },
    ]);
    expect(processImages).toHaveBeenCalledTimes(2);
  });
});
