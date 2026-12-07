import type { Job } from "bullmq";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Ядро воркера — `src/worker/processor.ts`.
 *
 * В интеграционных тестах воркер работает отдельным процессом, поэтому его
 * код не попадает в отчёт покрытия. Здесь он вызывается напрямую: зависимости
 * (БД, скраперы, внутренний API сайта, pipeline изображений) заменены
 * моками — так проверяются решения воркера: классификация ошибок, ретраи,
 * идемпотентность и правила перевода статусов элементов.
 */

const mocks = vi.hoisted(() => ({
  importFindUnique: vi.fn(),
  importUpdate: vi.fn(),
  itemUpdate: vi.fn(),
  itemFindMany: vi.fn(),
  processImages: vi.fn(),
  getScraper: vi.fn(),
  lookup: vi.fn(),
  createDraft: vi.fn(),
  updateScrapeData: vi.fn(),
  enrichImages: vi.fn(),
  extractSpecs: vi.fn(),
  translateProduct: vi.fn(),
}));

vi.mock("../../../src/lib/db", () => ({
  db: {
    import: { findUnique: mocks.importFindUnique, update: mocks.importUpdate },
    importItem: { update: mocks.itemUpdate, findMany: mocks.itemFindMany },
  },
}));

vi.mock("../../../src/lib/images", () => ({
  processImages: mocks.processImages,
  countReasons: () => ({}),
}));

vi.mock("../../../src/lib/scrapers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/lib/scrapers")>();
  return { ...actual, getScraper: mocks.getScraper };
});

vi.mock("../../../src/lib/siteApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/lib/siteApi")>();
  return {
    ...actual,
    lookup: mocks.lookup,
    createDraft: mocks.createDraft,
    updateScrapeData: mocks.updateScrapeData,
  };
});

vi.mock("../../../src/worker/enrich-images", () => ({
  enrichImages: mocks.enrichImages,
}));

vi.mock("../../../src/lib/extract-specs", () => ({
  extractSpecs: mocks.extractSpecs,
}));

vi.mock("../../../src/lib/translate", () => ({
  translateProduct: mocks.translateProduct,
}));

// Ретеншн чистит реальные каталоги/БД — в тесте процессора он не нужен,
// у него свои тесты (retention.test.ts).
vi.mock("../../../src/worker/retention", () => ({
  pruneImports: vi.fn().mockResolvedValue(0),
  pruneScraperLogs: vi.fn().mockResolvedValue(0),
}));

import { InvalidScrapedDataError, ScraperError } from "../../../src/lib/scrapers";
import { SiteApiError } from "../../../src/lib/siteApi";
import type { ImportItem } from "../../../src/generated/prisma";
import type { ScrapeJobData } from "../../../src/types/import";
import { processImport } from "../../../src/worker/processor";

const ITEM_URL = "https://www.amazon.com/dp/B000TEST01";

function fakeJob(overrides: Partial<Job<ScrapeJobData>> = {}): Job<ScrapeJobData> {
  return {
    id: "job-1",
    data: { importId: 42 },
    attemptsMade: 0,
    opts: { attempts: 3 },
    ...overrides,
  } as unknown as Job<ScrapeJobData>;
}

function fakeItem(overrides: Partial<ImportItem> = {}): ImportItem {
  return {
    id: 100,
    importId: 42,
    url: ITEM_URL,
    source: "amazon",
    status: "pending",
    productId: null,
    error: null,
    ...overrides,
  } as unknown as ImportItem;
}

function fakeRecord(items: ImportItem[], overrides: Record<string, unknown> = {}) {
  return {
    id: 42,
    kind: "import",
    status: "queued",
    items,
    ...overrides,
  };
}

const NORMALIZED_ITEM = {
  name: " Barbie Dreamtop Doll ",
  brand: "Mattel",
  description: "Описание товара",
  originalPrice: 59.99,
  originalCurrency: "USD",
  images: [{ url: "https://m.media-amazon.com/images/I/test.jpg" }],
  sourceUrl: ITEM_URL,
  source: "amazon",
};

function mockScraper(fetch: (url: string) => Promise<unknown>): void {
  mocks.getScraper.mockReturnValue({ fetch });
}

beforeEach(() => {
  vi.clearAllMocks();

  mocks.importFindUnique.mockResolvedValue(fakeRecord([fakeItem()]));
  mocks.importUpdate.mockResolvedValue({});
  mocks.itemUpdate.mockResolvedValue({});
  mocks.itemFindMany.mockResolvedValue([{ status: "created" }]);
  mocks.processImages.mockResolvedValue({
    considered: 1,
    downloaded: 1,
    accepted: 1,
    registered: 1,
    seenSkipped: 0,
    skipped: [],
    failed: [],
  });
  mocks.lookup.mockResolvedValue({});
  mocks.createDraft.mockResolvedValue({ productId: 7, existed: false });
  mocks.updateScrapeData.mockResolvedValue({ productId: 7 });
  mocks.enrichImages.mockResolvedValue({
    candidatesStored: 0,
    autoItem: null,
    autoSource: null,
    warning: null,
  });
  mockScraper(async () => NORMALIZED_ITEM);
  mocks.extractSpecs.mockResolvedValue(null);
  mocks.translateProduct.mockResolvedValue(null);
});

describe("worker/processor — обработка импорта", () => {
  it("пропускает задачу, если импорт не найден", async () => {
    mocks.importFindUnique.mockResolvedValue(null);

    const result = await processImport(fakeJob());

    expect(result).toEqual({
      importId: 42,
      status: "failed",
      created: 0,
      skipped: 0,
      updated: 0,
      failed: 0,
      pending: 0,
    });
    expect(mocks.importUpdate).not.toHaveBeenCalled();
    expect(mocks.getScraper).not.toHaveBeenCalled();
  });

  it("не трогает импорт, который уже помечен failed", async () => {
    mocks.importFindUnique.mockResolvedValue(fakeRecord([fakeItem()], { status: "failed" }));

    const result = await processImport(fakeJob());

    expect(result.status).toBe("failed");
    expect(mocks.importUpdate).not.toHaveBeenCalled();
    expect(mocks.getScraper).not.toHaveBeenCalled();
  });

  it("переводит импорт в processing и создаёт черновик на сайте", async () => {
    const result = await processImport(fakeJob());

    expect(mocks.importUpdate).toHaveBeenCalledWith({
      where: { id: 42 },
      data: { status: "processing" },
    });
    expect(mocks.lookup).toHaveBeenCalledWith([ITEM_URL]);
    expect(mocks.createDraft).toHaveBeenCalledWith({
      sourceUrl: ITEM_URL,
      sourceSite: "amazon",
      name: "Barbie Dreamtop Doll",
      brand: "Mattel",
      description: "Описание товара",
      originalPrice: 59.99,
      originalCurrency: "USD",
      // Обогащение (этап 9): specs нет, коды площадок извлечены из URL
      specs: undefined,
      sourceCodes: { amazon: "B000TEST01" },
    });
    expect(mocks.itemUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: { status: "created", productId: 7, error: null },
    });
    expect(mocks.processImages).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Barbie Dreamtop Doll" }),
      7,
      { refreshOnly: false },
    );
    expect(result).toEqual({
      importId: 42,
      status: "completed",
      created: 1,
      skipped: 0,
      updated: 0,
      failed: 0,
      pending: 0,
    });
  });

  it("характеристики из стадии извлечения попадают в черновик", async () => {
    mocks.extractSpecs.mockResolvedValue({
      specs: { character: "Dream Ella", material: "Vinyl" },
      provider: "openai-compat",
    });

    await processImport(fakeJob());

    expect(mocks.createDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        specs: { character: "Dream Ella", material: "Vinyl" },
      }),
    );
  });

  it("YouLoveIt: характеристики из описания не извлекаются LLM", async () => {
    // YouLoveIt — источник фотографий: описание общего характера, извлечение
    // характеристик из него даёт выдумки.
    mocks.importFindUnique.mockResolvedValue(
      fakeRecord([
        fakeItem({ source: "youloveit", url: "https://www.youloveit.com/dolls/1.html" }),
      ]),
    );
    mockScraper(async () => ({
      ...NORMALIZED_ITEM,
      source: "youloveit",
      sourceUrl: "https://www.youloveit.com/dolls/1.html",
    }));
    mocks.extractSpecs.mockResolvedValue({
      specs: { dollType: "Кукла моды" },
      provider: "openai-compat",
    });

    await processImport(fakeJob());

    expect(mocks.extractSpecs).not.toHaveBeenCalled();
    expect(mocks.createDraft).toHaveBeenCalledWith(
      expect.objectContaining({ specs: undefined }),
    );
  });

  it("значения атрибутов источника приоритетнее извлечённых", async () => {
    mockScraper(async () => ({ ...NORMALIZED_ITEM, specs: { material: "Пластик" } }));
    mocks.extractSpecs.mockResolvedValue({
      specs: { material: "Vinyl", character: "Dream Ella" },
      provider: "openai-compat",
    });

    await processImport(fakeJob());

    expect(mocks.createDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        specs: { character: "Dream Ella", material: "Пластик" },
      }),
    );
  });

  it("сбой стадии извлечения не ломает импорт", async () => {
    mocks.extractSpecs.mockRejectedValue(new ScraperError("провайдер не ответил"));

    const result = await processImport(fakeJob());

    expect(result.status).toBe("completed");
    expect(mocks.createDraft).toHaveBeenCalledWith(
      expect.objectContaining({ specs: undefined }),
    );
  });

  it("стадии извлечения и перевода делят один бюджет времени", async () => {
    await processImport(fakeJob());

    const extractOptions = mocks.extractSpecs.mock.calls[0][1];
    const translateOptions = mocks.translateProduct.mock.calls[0][1];
    expect(typeof extractOptions.deadline).toBe("number");
    expect(translateOptions.deadline).toBe(extractOptions.deadline);
  });

  it("фото исходной страницы не теряются, когда фолбек принёс свои", async () => {
    mocks.enrichImages.mockResolvedValue({
      candidatesStored: 1,
      autoItem: {
        ...NORMALIZED_ITEM,
        images: [{ url: "https://mattel.net/fallback.jpg" }],
      },
      autoSource: "mattel",
      warning: null,
    });

    await processImport(fakeJob());

    const item = mocks.processImages.mock.calls[0][0];
    expect(item.images.map((image: { url: string }) => image.url)).toEqual([
      "https://mattel.net/fallback.jpg",
      "https://m.media-amazon.com/images/I/test.jpg",
    ]);
  });

  it("пропускает элемент, если товар уже известен сайту (lookup)", async () => {
    mocks.lookup.mockResolvedValue({ [ITEM_URL]: 55 });

    const result = await processImport(fakeJob());

    expect(mocks.getScraper).not.toHaveBeenCalled();
    expect(mocks.createDraft).not.toHaveBeenCalled();
    expect(mocks.itemUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: { status: "skipped", productId: 55, error: null },
    });
    expect(result.skipped).toBe(1);
    expect(result.created).toBe(0);
  });

  it("пропускает элемент, если черновик уже существует (existed)", async () => {
    mocks.createDraft.mockResolvedValue({ productId: 9, existed: true });

    const result = await processImport(fakeJob());

    expect(mocks.itemUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: { status: "skipped", productId: 9, error: null },
    });
    expect(mocks.processImages).not.toHaveBeenCalled();
    expect(result.skipped).toBe(1);
  });

  it("не считает ошибку pipeline изображений ошибкой элемента", async () => {
    mocks.processImages.mockRejectedValue(new Error("storage unavailable"));

    const result = await processImport(fakeJob());

    expect(mocks.itemUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: { status: "created", productId: 7, error: null },
    });
    expect(result.created).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.status).toBe("completed");
  });

  it("возвращает элемент в pending при ретрируемой ошибке и повторяет задачу", async () => {
    mockScraper(async () => {
      throw new ScraperError("провайдер недоступен");
    });

    await expect(processImport(fakeJob({ attemptsMade: 0 }))).rejects.toThrow(
      /будут повторены/,
    );

    expect(mocks.itemUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: { status: "pending", error: null },
    });
    expect(mocks.itemFindMany).not.toHaveBeenCalled();
  });

  it("помечает элемент failed на последней попытке", async () => {
    mockScraper(async () => {
      throw new ScraperError("провайдер недоступен");
    });
    mocks.itemFindMany.mockResolvedValue([{ status: "failed" }]);

    const result = await processImport(fakeJob({ attemptsMade: 2 }));

    expect(mocks.itemUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: { status: "failed", error: "провайдер недоступен" },
    });
    expect(result.failed).toBe(1);
    expect(result.status).toBe("failed");
  });

  it("не повторяет неретируемые ошибки данных адаптера", async () => {
    mockScraper(async () => ({ name: "" }));

    const result = await processImport(fakeJob({ attemptsMade: 0 }));

    expect(mocks.itemUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: {
        status: "failed",
        error: expect.stringContaining("некорректные данные") as unknown as string,
      },
    });
    expect(result.failed).toBe(1);
  });

  it("считает неизвестную ошибку ретрируемой", async () => {
    mockScraper(async () => {
      throw new Error("непредвиденный сбой");
    });

    await expect(processImport(fakeJob({ attemptsMade: 0 }))).rejects.toThrow(
      /будут повторены/,
    );

    expect(mocks.itemUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: { status: "pending", error: null },
    });
  });

  it("ошибка сайта 404 при refresh не повторяется", async () => {
    mocks.importFindUnique.mockResolvedValue(
      fakeRecord([fakeItem({ productId: 12 })], { kind: "refresh" }),
    );
    mocks.updateScrapeData.mockRejectedValue(
      new SiteApiError("Товар не найден", { code: "NOT_FOUND", status: 404 }),
    );
    mocks.itemFindMany.mockResolvedValue([{ status: "failed" }]);

    const result = await processImport(fakeJob({ attemptsMade: 0 }));

    expect(mocks.itemUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: { status: "failed", error: "Товар не найден" },
    });
    expect(result.failed).toBe(1);
  });

  it("refresh без productId помечает элемент failed", async () => {
    mocks.importFindUnique.mockResolvedValue(
      fakeRecord([fakeItem({ productId: null })], { kind: "refresh" }),
    );
    mocks.itemFindMany.mockResolvedValue([{ status: "failed" }]);

    const result = await processImport(fakeJob());

    expect(mocks.getScraper).not.toHaveBeenCalled();
    expect(mocks.itemUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: { status: "failed", error: "Не указан товар для обновления" },
    });
    expect(result.failed).toBe(1);
  });

  it("refresh обновляет данные товара и дописывает изображения", async () => {
    mocks.importFindUnique.mockResolvedValue(
      fakeRecord([fakeItem({ productId: 12 })], { kind: "refresh" }),
    );
    mocks.itemFindMany.mockResolvedValue([{ status: "updated" }]);

    const result = await processImport(fakeJob());

    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.createDraft).not.toHaveBeenCalled();
    expect(mocks.updateScrapeData).toHaveBeenCalledWith(
      12,
      expect.objectContaining({
        originalPrice: 59.99,
        originalCurrency: "USD",
        descriptionIfEmpty: "Описание товара",
        lastScrapedAt: expect.any(String) as unknown as string,
      }),
    );
    expect(mocks.processImages).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Barbie Dreamtop Doll" }),
      12,
      { refreshOnly: true },
    );
    expect(mocks.itemUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: {
        status: "updated",
        productId: 12,
        error: null,
        details: JSON.stringify({
          photoSource: "original",
          descriptionSource: "amazon",
          translationProvider: null,
          translationWarnings: 0,
        }),
      },
    });
    expect(result.updated).toBe(1);
    expect(result.status).toBe("completed");
  });

  it("не обрабатывает элементы с уже завершённым статусом", async () => {
    mocks.importFindUnique.mockResolvedValue(
      fakeRecord([fakeItem({ status: "created" }), fakeItem({ id: 101, status: "skipped" })]),
    );

    const result = await processImport(fakeJob());

    expect(mocks.getScraper).not.toHaveBeenCalled();
    expect(result.created).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.failed).toBe(0);
  });

  it("ошибка данных адаптера попадает в элемент как failed без ретрая", async () => {
    mockScraper(async () => {
      throw new InvalidScrapedDataError("поле name пустое");
    });
    mocks.itemFindMany.mockResolvedValue([{ status: "failed" }]);

    const result = await processImport(fakeJob({ attemptsMade: 0 }));

    expect(mocks.itemUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: { status: "failed", error: "поле name пустое" },
    });
    expect(result.failed).toBe(1);
  });
  it("оригиналы учёта: EN-линейка и персонаж уходят в черновик, originalName в details", async () => {
    mocks.extractSpecs.mockResolvedValue({
      specs: { productLine: "Signature", character: "Barbie" },
      provider: "openai-compat",
    });

    await processImport(fakeJob());

    expect(mocks.createDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        lineOriginal: "Signature",
        characterOriginal: "Barbie",
      }),
    );

    const lastItemUpdate = mocks.itemUpdate.mock.calls.at(-1)?.[0] as {
      data: { details?: string };
    };
    const details = JSON.parse(lastItemUpdate.data.details ?? "{}") as {
      originalName?: string;
    };
    expect(details.originalName).toBe("Barbie Dreamtop Doll");
  });
});
