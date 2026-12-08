import { db } from "../lib/db";
import { env } from "../lib/env";
import { logger } from "../lib/logger";
import { isMattelBrand } from "../lib/brands";
import {
  autoMatchThreshold,
  rankCandidates,
  type MatchSubject,
} from "../lib/matching";
import {
  getScraper,
  normalizedItemSchema,
  type NormalizedItem,
} from "../lib/scrapers";
import { downloadImage } from "../lib/images/downloader";
import { getStorage } from "../lib/storage";
import { FirecrawlClient } from "../lib/scrapers/firecrawl";
import { YOULOVEIT_SOURCE, searchYouLoveIt } from "../lib/scrapers/youloveit";

/**
 * Обогащение картинками (этап 9).
 *
 * Приоритет источников изображений товара:
 *   1. youloveit.com — статья-кандидат с уверенным совпадением;
 *   2. mattel.com — только для брендов из ассортимента Mattel (фолбек);
 *   3. страница исходного URL — прежний пайплайн (processImages).
 *
 * Найденные кандидаты сохраняются в ImageCandidate: уверенный — status=auto
 * (его фото скачивает вызывающий код), остальные — pending для ручного
 * выбора в админке. Любая ошибка этапа не ломает импорт: источник
 * возвращается к картинкам исходного URL.
 */

export interface EnrichImagesResult {
  /** Сколько кандидатов-картинок сохранено (все источники) */
  candidatesStored: number;
  /** Совпадение принято автоматически: NormalizedItem с картинками источника */
  autoItem: NormalizedItem | null;
  /** Откуда взяты авто-картинки: youloveit | mattel | null */
  autoSource: "youloveit" | "mattel" | null;
  /** Предупреждение этапа (для лога/деталей импорта) */
  warning: string | null;
}

const MATTEL_SOURCE = "mattel";
/** Сколько дополнительных страниц-кандидатов разбирать для ручного выбора. */
const EXTRA_PAGES_TO_FETCH = 2;

export async function enrichImages(params: {
  itemId: number;
  productId: number;
  itemUrl: string;
  source: string;
  name: string;
  brand?: string | null;
}): Promise<EnrichImagesResult> {
  // SCRAPER_MODE=stub — детерминированный режим без внешних вызовов (dev,
  // тесты): обогащение пропускается целиком, картинки — из исходного URL.
  if (env.SCRAPER_MODE === "stub") {
    return {
      candidatesStored: 0,
      autoItem: null,
      autoSource: null,
      warning: "SCRAPER_MODE=stub — обогащение отключено",
    };
  }

  const subject: MatchSubject = {
    name: params.name,
    brand: params.brand ?? null,
  };
  const query = buildQuery(subject);

  const youloveitCandidates = await safeSearchYouLoveIt(query);
  if (youloveitCandidates === null) {
    // Источник недоступен/не настроен — переходим к mattel, затем к основному
    logger.warn(
      { itemId: params.itemId, productId: params.productId },
      "YouLoveIt: поиск недоступен — пробуем mattel-фолбек",
    );
  }

  const threshold = autoMatchThreshold();
  const ranked = rankCandidates(subject, youloveitCandidates ?? []);
  const auto = ranked.find((entry) => entry.score >= threshold) ?? null;

  // 1. Уверенное совпадение youloveit: разбираем страницу кандидата
  if (auto !== null) {
    const result = await tryAutoFromYouLoveIt(params, auto.candidate.url, auto.score, ranked);
    if (result !== null) return result;
  }

  // 2. Фолбек mattel.com (только бренды из ассортимента Mattel).
  // Для товара с mattel.com фолбек не нужен: страница товара уже даёт свои
  // фото, а поиск по имени однажды приводил на страницу коллекции.
  if (params.source !== MATTEL_SOURCE && isMattelBrand(params.brand)) {
    const mattelResult = await tryMattelFallback(params, subject, query, threshold);
    if (mattelResult !== null) return mattelResult;
  } else if (params.source === MATTEL_SOURCE) {
    logger.info(
      { itemId: params.itemId, productId: params.productId },
      "Mattel: фолбек не нужен — источник уже mattel.com",
    );
  }

  // 3. Ничего не нашли: сохраняем кандидатов, если поиск отработал
  const stored = youloveitCandidates
    ? await storeCandidates(params.itemId, params.productId, ranked, [])
    : 0;

  return {
    candidatesStored: stored,
    autoItem: null,
    autoSource: null,
    warning:
      youloveitCandidates === null
        ? "Поиск youloveit недоступен"
        : auto === null
          ? "Совпадений с youloveit не найдено"
          : null,
  };
}

/** Разбирает страницу авто-кандидата и сохраняет остальных. null — не получилось. */
async function tryAutoFromYouLoveIt(
  params: { itemId: number; productId: number; name: string },
  pageUrl: string,
  score: number,
  ranked: ReturnType<typeof rankCandidates<YouLoveItCandidate>>,
): Promise<EnrichImagesResult | null> {
  try {
    const adapter = getScraper(YOULOVEIT_SOURCE);
    const autoItem = normalizedItemSchema.parse(await adapter.fetch(pageUrl));

    // Дополнительные страницы — кандидаты для ручного выбора
    const extraPages = ranked
      .filter((entry) => entry.candidate.url !== pageUrl && entry.score >= 0.3)
      .slice(0, EXTRA_PAGES_TO_FETCH);

    const pendingImages = await collectExtraImages(extraPages);

    const stored = await storeCandidates(params.itemId, params.productId, ranked, pendingImages, {
      autoPageUrl: pageUrl,
      autoScore: score,
    });

    logger.info(
      {
        itemId: params.itemId,
        productId: params.productId,
        pageUrl,
        score,
        autoImages: autoItem.images.length,
        candidatesStored: stored,
      },
      "YouLoveIt: совпадение принято автоматически",
    );

    return {
      candidatesStored: stored,
      autoItem,
      autoSource: YOULOVEIT_SOURCE as "youloveit",
      warning: null,
    };
  } catch (error) {
    logger.warn(
      {
        itemId: params.itemId,
        productId: params.productId,
        pageUrl,
        reason: error instanceof Error ? error.name : "unknown",
        message: error instanceof Error ? error.message : "неизвестная ошибка",
      },
      "YouLoveIt: авто-кандидат не разобран — фолбек",
    );
    return null;
  }
}

/** Фолбек mattel.com: поиск Firecrawl + разбор лучшей страницы. */
async function tryMattelFallback(
  params: { itemId: number; productId: number; name: string; brand?: string | null },
  subject: MatchSubject,
  query: string,
  threshold: number,
): Promise<EnrichImagesResult | null> {
  try {
    const client = new FirecrawlClient();
    const hits = await client.search(`site:mattel.com ${query}`, 5);
    if (hits.length === 0) {
      return { candidatesStored: 0, autoItem: null, autoSource: null, warning: "Mattel: совпадений не найдено" };
    }

    // Страницы коллекций и категорий — не товары: у них нет своих фото
    // (у коллекции единственное изображение — логотип сайта).
    const productHits = hits.filter((hit) => isMattelProductPage(hit.url));
    if (productHits.length === 0) {
      return {
        candidatesStored: 0,
        autoItem: null,
        autoSource: null,
        warning: "Mattel: страницы товара не найдены",
      };
    }

    const ranked = rankCandidates(subject, productHits);
    const best = ranked.find((entry) => entry.score >= threshold) ?? ranked[0];

    const adapter = getScraper(MATTEL_SOURCE);
    const autoItem = normalizedItemSchema.parse(await adapter.fetch(best.candidate.url));

    const stored = await storeMattelCandidates(
      params.itemId,
      params.productId,
      ranked,
      autoItem,
      best.candidate.url,
    );

    logger.info(
      {
        itemId: params.itemId,
        productId: params.productId,
        pageUrl: best.candidate.url,
        score: best.score,
        autoImages: autoItem.images.length,
        candidatesStored: stored,
      },
      "Mattel: фолбек применён",
    );

    return {
      candidatesStored: stored,
      autoItem,
      autoSource: MATTEL_SOURCE as "mattel",
      warning: null,
    };
  } catch (error) {
    logger.warn(
      {
        itemId: params.itemId,
        productId: params.productId,
        reason: error instanceof Error ? error.name : "unknown",
        message: error instanceof Error ? error.message : "неизвестная ошибка",
      },
      "Mattel: фолбек не сработал — остаются картинки источника",
    );
    return null;
  }
}

interface YouLoveItCandidate {
  url: string;
  title: string;
}

/** Страница товара mattel.com — путь содержит /products/. */
function isMattelProductPage(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).pathname.includes("/products/");
  } catch {
    return false;
  }
}

async function safeSearchYouLoveIt(
  query: string,
): Promise<YouLoveItCandidate[] | null> {
  try {
    const results = await searchYouLoveIt(query, { limit: 10 });
    return results.map((item) => ({ url: item.url, title: item.title }));
  } catch (error) {
    logger.debug(
      {
        reason: error instanceof Error ? error.name : "unknown",
        message: error instanceof Error ? error.message : "",
      },
      "YouLoveIt: поиск вернул ошибку",
    );
    return null;
  }
}

/** Разбирает дополнительные страницы и собирает их картинки для кандидатов. */
async function collectExtraImages(
  pages: { candidate: YouLoveItCandidate; score: number }[],
): Promise<{ pageUrl: string; title: string; score: number; images: NormalizedItem["images"] }[]> {
  const collected: { pageUrl: string; title: string; score: number; images: NormalizedItem["images"] }[] = [];
  const adapter = getScraper(YOULOVEIT_SOURCE);

  for (const page of pages) {
    try {
      const item = normalizedItemSchema.parse(await adapter.fetch(page.candidate.url));
      collected.push({
        pageUrl: page.candidate.url,
        title: page.candidate.title,
        score: page.score,
        images: item.images,
      });
    } catch {
      // Страница не разобралась — просто пропускаем её картинки
    }
  }

  return collected;
}

async function storeCandidates(
  itemId: number,
  productId: number,
  ranked: { candidate: YouLoveItCandidate; score: number }[],
  pendingImages: { pageUrl: string; title: string; score: number; images: NormalizedItem["images"] }[],
  auto?: { autoPageUrl: string; autoScore: number },
): Promise<number> {
  const threshold = autoMatchThreshold();
  const rows: {
    itemId: number;
    productId: number;
    pageUrl: string;
    title: string;
    sourceUrl: string;
    previewPath: null;
    score: number;
    status: "auto" | "pending";
    source: string;
  }[] = [];

  for (const page of pendingImages) {
    for (const image of imageUrls(page.images).slice(0, env.IMAGE_MAX_CANDIDATES_PER_ITEM)) {
      rows.push({
        itemId,
        productId,
        pageUrl: page.pageUrl,
        title: page.title,
        sourceUrl: image,
        previewPath: null,
        score: page.score,
        status: "pending",
        source: YOULOVEIT_SOURCE,
      });
    }
  }

  // Авто-кандидат помечаем, даже если его картинки не в pending-наборе
  if (auto) {
    const existing = rows.find(
      (row) => row.pageUrl === auto.autoPageUrl && row.status === "pending",
    );
    if (existing && auto.autoScore >= threshold) {
      existing.status = "auto";
    }
  }

  await dedupeAndCreate(itemId, rows);
  await attachPreviews(rows);
  return rows.length;
}

async function storeMattelCandidates(
  itemId: number,
  productId: number,
  ranked: { candidate: { url: string; title: string }; score: number }[],
  autoItem: NormalizedItem,
  autoPageUrl: string,
): Promise<number> {
  const rows = [];
  for (const image of imageUrls(autoItem.images).slice(0, env.IMAGE_MAX_CANDIDATES_PER_ITEM)) {
    rows.push({
      itemId,
      productId,
      pageUrl: autoPageUrl,
      title: autoItem.name,
      sourceUrl: image,
      previewPath: null,
      score: ranked.find((entry) => entry.candidate.url === autoPageUrl)?.score ?? 0,
      status: "auto" as const,
      source: MATTEL_SOURCE,
    });
  }

  await dedupeAndCreate(itemId, rows);
  await attachPreviews(rows);
  return rows.length;
}

async function dedupeAndCreate(
  itemId: number,
  rows: {
    itemId: number;
    productId: number;
    pageUrl: string;
    title: string;
    sourceUrl: string;
    previewPath: null;
    score: number;
    status: "auto" | "pending";
    source: string;
  }[],
): Promise<void> {
  if (rows.length === 0) return;
  // Уникальность [itemId, sourceUrl] обеспечивает схема; дубли по источникам
  // (одна картинка на двух страницах) гасим в памяти
  const seen = new Set<string>();
  const unique = rows.filter((row) => {
    if (seen.has(row.sourceUrl)) return false;
    seen.add(row.sourceUrl);
    return true;
  });

  try {
    await db.imageCandidate.createMany({ data: unique });
  } catch (error) {
    // Повторная обработка элемента: кандидаты уже сохранены
    logger.debug(
      { itemId, reason: error instanceof Error ? error.name : "unknown" },
      "Кандидаты уже сохранены — пропускаем досев",
    );
  }
}

function imageUrls(images: NormalizedItem["images"]): string[] {
  return images.map((image) => image.url);
}

/**
 * Превью кандидатов: маленький webp в хранилище (dev — public/images/uploads,
 * prod — S3). Отдельный ключ не нужен: это служебные файлы админки, витрина
 * их не читает. Ошибка одного превью не отменяет остальных.
 */
async function attachPreviews(
  rows: { itemId: number; sourceUrl: string; previewPath: string | null }[],
): Promise<void> {
  const storage = getStorage();

  for (const row of rows.slice(0, 12)) {
    try {
      const downloaded = await downloadImage(row.sourceUrl, {
        // Referer — страница кандидата: часть источников отдают картинки
        // только с правильным реферером. Пусть будет страница товара.
        referer: new URL(row.sourceUrl).origin,
        allowPrivateHosts: env.IMAGE_ALLOW_PRIVATE_HOSTS,
      });
      const key = `candidates/${randomToken()}.webp`;
      await storage.uploadImage(await resizePreview(downloaded.buffer), key, "image/webp");
      row.previewPath = key;
      // Строки уже созданы dedupeAndCreate с previewPath = null: без записи
      // в БД путь живёт только в памяти, и превью в админке всегда пустые.
      await db.imageCandidate.updateMany({
        where: { itemId: row.itemId, sourceUrl: row.sourceUrl },
        data: { previewPath: key },
      });
    } catch (error) {
      logger.debug(
        {
          reason: error instanceof Error ? error.name : "unknown",
          message: error instanceof Error ? error.message : "",
        },
        "Превью кандидата не сохранено",
      );
    }
  }
}

/** Превью 320px по широкой стороне, webp quality 70. */
async function resizePreview(buffer: Buffer): Promise<Buffer> {
  const sharpModule = (await import("sharp")) as unknown as {
    default: typeof import("sharp");
  };
  const sharp = sharpModule.default ?? (sharpModule as unknown as typeof import("sharp"));
  return sharp(buffer)
    .resize({ width: 320, height: 320, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 70 })
    .toBuffer();
}

function randomToken(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function buildQuery(subject: MatchSubject): string {
  return `${subject.brand ?? ""} ${subject.name}`.replace(/\s+/g, " ").trim();
}

// Импорты, нужные только в типах, держим внизу, чтобы не дублировать
