import { env } from "../env";
import { StorageError } from "../errors";
import type { NormalizedItem } from "../scrapers";
import { registerImages, type RegisterImageInput } from "../siteApi";
import { getStorage, type Storage } from "../storage";
import { ImageConversionError, convertToWebp } from "./converter";
import {
  IMAGE_ITEM_BUDGET_MS,
  ImageDownloadError,
  createImageAgent,
  downloadImage,
  type AddressResolver,
  type DownloadedImage,
} from "./downloader";
import { sha256 } from "./hash";
import type { Dispatcher } from "undici";

/**
 * Обработка изображений NormalizedItem: скачать, проверить, сконвертировать
 * в WebP, сохранить и зарегистрировать в каталоге сайта.
 *
 * Никаких прямых записей в ProductImage: всё идёт через siteApi.registerImages.
 * Ошибки отдельных картинок не прерывают обработку остальных. Ошибка
 * регистрации пробрасывается, но вызывающий воркер обязан её проглотить:
 * товар уже создан и не должен уходить в повтор.
 */

const DOWNLOAD_CONCURRENCY = 3;

export interface ImageOutcome {
  url: string;
  reason: string;
  /** Content-Type ответа; undefined, если сервер его не прислал. */
  contentType?: string;
}

/** Загруженный файл: публичный URL, sha256 и исходная ссылка на картинку. */
export interface CollectedPhoto {
  url: string;
  sha256: string;
  sourceUrl: string;
}

export interface ProcessImagesResult {
  productId: number;
  /** Сколько кандидатов реально просмотрено (не больше 2 × лимита). */
  considered: number;
  /** Успешно скачано с валидной сигнатурой (включая дубли и мелкие). */
  downloaded: number;
  /** Принято после конвертации. */
  accepted: number;
  /** Принятые файлы в хранилище — их регистрирует сайт. */
  files: CollectedPhoto[];
  /** Сколько новых записей создал сайт (при повторе может быть 0). */
  registered: number;
  /** Пропущено как уже обработанное ранее (режим refresh). */
  seenSkipped: number;
  skipped: ImageOutcome[];
  failed: ImageOutcome[];
}

export interface ProcessImagesOptions {
  storage?: Storage;
  register?: typeof registerImages;
  allowPrivateHosts?: boolean;
  maxPerItem?: number;
  /** Для тестов: общий дедлайн и таймаут файла. */
  deadline?: number;
  fileTimeoutMs?: number;
  /** Для тестов SSRF: подменяемый DNS-резолвер. */
  resolver?: AddressResolver;
  /** Для тестов: подменяемый HTTP dispatcher. */
  dispatcher?: Dispatcher;
  /** refresh: обрабатывать только URL, которых нет в SeenImage. */
  refreshOnly?: boolean;
  /** Для тестов: не писать SeenImage в БД. */
  trackSeen?: boolean;
}

interface PreparedImage {
  index: number;
  sha256: string;
  sourceUrl: string;
}

interface CandidateResult {
  index: number;
  image?: DownloadedImage;
  error?: unknown;
}

export async function processImages(
  item: NormalizedItem,
  productId: number,
  options: ProcessImagesOptions = {},
): Promise<ProcessImagesResult> {
  const maxPerItem = options.maxPerItem ?? env.IMAGE_MAX_PER_ITEM;
  const allowPrivateHosts =
    options.allowPrivateHosts ?? env.IMAGE_ALLOW_PRIVATE_HOSTS;
  const storage = options.storage ?? getStorage();
  const register = options.register ?? registerImages;
  const deadline = options.deadline ?? Date.now() + IMAGE_ITEM_BUDGET_MS;
  const referer = new URL(item.sourceUrl).origin;
  const trackSeen = options.trackSeen ?? true;
  const seenBefore = options.refreshOnly
    ? await loadSeenUrls(productId)
    : new Set<string>();

  // В режиме refresh уже обработанные URL не трогаем: так удалённое
  // администратором фото не вернётся на страницу.
  const available = options.refreshOnly
    ? item.images.filter((image) => !seenBefore.has(image.url))
    : item.images;
  const seenSkipped = item.images.length - available.length;

  // Просматриваем не больше двух лимитов кандидатов: хватит на замену
  // мелких/битых, но не даст бесконечно долго перебирать весь список.
  // Логотипы и иконки магазина фото товара не заменяют — пропускаем до загрузки.
  const candidates = available
    .filter((image) => !isServiceImage(image.url))
    .slice(0, maxPerItem * 2);

  const result: ProcessImagesResult = {
    productId,
    considered: 0,
    downloaded: 0,
    accepted: 0,
    files: [],
    registered: 0,
    seenSkipped,
    skipped: [],
    failed: [],
  };

  const accepted: PreparedImage[] = [];
  const acceptedHashes = new Set<string>();
  /** URL, которые обработаны окончательно (успех или постоянный отказ). */
  const permanentUrls = new Set<string>();

  const agent = options.dispatcher
    ? null
    : createImageAgent(allowPrivateHosts, options.resolver);

  try {
    for (
      let start = 0;
      start < candidates.length && accepted.length < maxPerItem;
      start += DOWNLOAD_CONCURRENCY
    ) {
      const batch = candidates.slice(start, start + DOWNLOAD_CONCURRENCY);
      result.considered += batch.length;

      const downloads = await Promise.all(
        batch.map(async (candidate, offset): Promise<CandidateResult> => {
          const index = start + offset;

          try {
            const image = await downloadImage(candidate.url, {
              referer,
              allowPrivateHosts,
              dispatcher: agent ?? options.dispatcher,
              resolver: options.resolver,
              deadline,
              fileTimeoutMs: options.fileTimeoutMs,
            });

            return { index, image };
          } catch (error) {
            return { index, error };
          }
        }),
      );

      for (const download of downloads) {
        if (accepted.length >= maxPerItem) break;

        const candidate = candidates[download.index];
        if (!candidate) continue;

        if (!download.image) {
          const failure = failureOf(download.error);
          result.failed.push({
            url: displayImageUrl(candidate.url),
            reason: failure.reason,
            contentType: failure.contentType,
          });
          if (isPermanentFailure(failure.reason)) {
            permanentUrls.add(candidate.url);
          }
          continue;
        }

        result.downloaded += 1;
        const hash = sha256(download.image.buffer);

        // Дубликаты одного товара схлопываются до регистрации: сайт тоже
        // умеет это по sha256, но незачем конвертировать и грузить лишнее.
        if (acceptedHashes.has(hash)) {
          result.skipped.push({
            url: displayImageUrl(candidate.url),
            reason: "duplicate",
            contentType: download.image.contentType || undefined,
          });
          permanentUrls.add(candidate.url);
          continue;
        }

        try {
          // sharp работает с одной картинкой за раз — этот цикл последовательный.
          const converted = await convertToWebp(download.image.buffer);
          await storage.uploadImage(
            converted.buffer,
            `${hash}.webp`,
            "image/webp",
          );

          accepted.push({
            index: download.index,
            sha256: hash,
            sourceUrl: candidate.url,
          });
          acceptedHashes.add(hash);
        } catch (error) {
          const failure = failureOf(error);
          const outcome: ImageOutcome = {
            url: displayImageUrl(candidate.url),
            reason: failure.reason,
            contentType:
              failure.contentType ?? (download.image.contentType || undefined),
          };

          if (error instanceof ImageConversionError && error.reason === "too_small") {
            result.skipped.push(outcome);
          } else {
            result.failed.push(outcome);
          }

          if (error instanceof ImageConversionError) {
            permanentUrls.add(candidate.url);
          }
        }
      }
    }

    accepted.sort((left, right) => left.index - right.index);

    result.accepted = accepted.length;
    result.files = accepted.map((entry) => ({
      url: storage.getPublicImageUrl(`${entry.sha256}.webp`),
      sha256: entry.sha256,
      sourceUrl: entry.sourceUrl,
    }));

    if (accepted.length === 0) {
      await recordSeenImages(productId, permanentUrls, trackSeen);
      return result;
    }

    const images: RegisterImageInput[] = result.files.map((file, index) => ({
      url: file.url,
      sha256: file.sha256,
      sourceUrl: file.sourceUrl,
      sortOrder: index,
      isMain: index === 0,
    }));

    const response = await register(productId, images);
    result.registered = response.created;

    for (const entry of accepted) permanentUrls.add(entry.sourceUrl);
    await recordSeenImages(productId, permanentUrls, trackSeen);

    return result;
  } finally {
    await agent?.close().catch(() => {
      // Сокеты закроются вместе с процессом.
    });
  }
}

/** Служебная картинка магазина (логотип, иконка, спрайт) — не фото товара. */
function isServiceImage(rawUrl: string): boolean {
  try {
    const path = new URL(rawUrl).pathname.toLowerCase();
    return /(^|[/_.-])(logo|icon|sprite|placeholder)([/_.-]|$)/.test(path);
  } catch {
    return false;
  }
}

/** Причины, после которых URL больше не нужно пробовать (refresh). */
function isPermanentFailure(reason: string): boolean {
  if (
    reason === "duplicate" ||
    reason === "too_small" ||
    reason === "invalid_image" ||
    reason === "too_large" ||
    reason === "invalid_url" ||
    reason === "unsupported_protocol" ||
    reason === "ssrf_blocked" ||
    reason === "non_image_content_type" ||
    reason === "missing_content_type_invalid_body" ||
    reason === "unsupported_format" ||
    reason === "blocked_html"
  ) {
    return true;
  }

  const http = /^http_(\d{3})$/.exec(reason);
  if (http) {
    const status = Number(http[1]);
    return status >= 400 && status < 500 && status !== 408 && status !== 429;
  }

  return false;
}

async function loadSeenUrls(productId: number): Promise<Set<string>> {
  const { db } = await import("../db");
  const rows = await db.seenImage.findMany({
    where: { productId },
    select: { sourceUrl: true },
  });

  return new Set(rows.map((row) => row.sourceUrl));
}

async function recordSeenImages(
  productId: number,
  urls: Set<string>,
  trackSeen: boolean,
): Promise<void> {
  if (!trackSeen || urls.size === 0) return;

  const { db } = await import("../db");
  // SQLite не поддерживает skipDuplicates у createMany; upsert идемпотентен.
  await db.$transaction(
    [...urls].map((sourceUrl) =>
      db.seenImage.upsert({
        where: { productId_sourceUrl: { productId, sourceUrl } },
        create: { productId, sourceUrl },
        update: {},
      }),
    ),
  );
}

/** Одна строка для лога: без query и фрагмента, чтобы не тащить токены. */
export function displayImageUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    return `${url.origin}${url.pathname}`;
  } catch {
    return "<invalid-url>";
  }
}

/** Счётчик причин для одной итоговой строки лога: причина + Content-Type. */
export function countReasons(outcomes: ImageOutcome[]): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const outcome of outcomes) {
    const contentType = outcome.contentType ?? "отсутствует";
    const key = `${outcome.reason} (ct=${contentType})`;
    counts[key] = (counts[key] ?? 0) + 1;
  }

  return counts;
}

function failureOf(error: unknown): { reason: string; contentType?: string } {
  if (error instanceof ImageDownloadError) {
    return { reason: error.reason, contentType: error.contentType };
  }

  if (error instanceof ImageConversionError) {
    return { reason: error.reason };
  }

  if (error instanceof StorageError) return { reason: "storage" };

  return { reason: "error" };
}
