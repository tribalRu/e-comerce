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

export interface ProcessImagesResult {
  productId: number;
  /** Сколько кандидатов реально просмотрено (не больше 2 × лимита). */
  considered: number;
  /** Успешно скачано с валидной сигнатурой (включая дубли и мелкие). */
  downloaded: number;
  /** Принято после конвертации. */
  accepted: number;
  /** Сколько новых записей создал сайт (при повторе может быть 0). */
  registered: number;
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

  // Просматриваем не больше двух лимитов кандидатов: хватит на замену
  // мелких/битых, но не даст бесконечно долго перебирать весь список.
  const candidates = item.images.slice(0, maxPerItem * 2);

  const result: ProcessImagesResult = {
    productId,
    considered: 0,
    downloaded: 0,
    accepted: 0,
    registered: 0,
    skipped: [],
    failed: [],
  };

  const accepted: PreparedImage[] = [];
  const acceptedHashes = new Set<string>();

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
        }
      }
    }

    result.accepted = accepted.length;

    if (accepted.length === 0) {
      return result;
    }

    accepted.sort((left, right) => left.index - right.index);

    const images: RegisterImageInput[] = accepted.map((entry, index) => ({
      url: storage.getPublicImageUrl(`${entry.sha256}.webp`),
      sha256: entry.sha256,
      sourceUrl: entry.sourceUrl,
      sortOrder: index,
      isMain: index === 0,
    }));

    const response = await register(productId, images);
    result.registered = response.created;

    return result;
  } finally {
    await agent?.close().catch(() => {
      // Сокеты закроются вместе с процессом.
    });
  }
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
