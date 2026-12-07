import { ImporterError } from "../errors";
import { processImages, type CollectedPhoto } from "../images";
import { logger } from "../logger";
import { getScraper } from "../scrapers";
import { UnsupportedSourceError } from "../scrapers/base";
import { fetchToybytoyArticle, normalizeToybytoyArticleUrl } from "../scrapers/toybytoy";
import { detectSource, normalizeUrl, type SourceName } from "./index";

export type { CollectedPhoto } from "../images";

/**
 * Сбор одного источника товара по ссылке: текст + уже загруженные фото.
 *
 * Запрос короткий — одна ссылка: админка перебирает ссылки сама и показывает
 * прогресс. Файлы фото грузит importer в своё хранилище, а записи галереи
 * заводит сайт (register здесь — заглушка). Ошибка источника не роняет
 * сбор: источник получает status "error" с безопасным сообщением.
 */

export type CollectSource = "toybytoy" | SourceName;

export interface CollectedSource {
  /** Имя источника: toybytoy, amazon, … ("unknown" — домен не поддерживается). */
  source: string;
  /** Ссылка: нормализованная в успехе, исходная — в ошибке. */
  url: string;
  status: "ok" | "error";
  name?: string;
  description?: string;
  /** Только сообщение ошибки — без стектрейса и секретов. */
  error?: string;
  photos: CollectedPhoto[];
  /**
   * Все варианты страницы (линейка/набор): по элементу на куклу, включая
   * первый. Есть только когда вариантов больше одного; сам объект-носитель
   * равен variants[0] (обратная совместимость контракта).
   */
  variants?: CollectedSource[];
}

/**
 * toybytoy — статья о кукле; остальные источники — адаптеры скраперов.
 * Неизвестный домен → null; программные ошибки пробрасываются.
 */
export function detectCollectSource(rawUrl: string): CollectSource | null {
  const hostname = hostnameOf(rawUrl);
  if (hostname === "toybytoy.com" || hostname === "www.toybytoy.com") {
    return "toybytoy";
  }

  try {
    return detectSource(rawUrl);
  } catch (error) {
    // Неизвестный домен — обычный ответ; программная ошибка — пробрасывается.
    if (error instanceof UnsupportedSourceError) return null;
    throw error;
  }
}

export async function collectSource(
  url: string,
  productId: number,
): Promise<CollectedSource> {
  const source = detectCollectSource(url);
  if (!source) {
    return {
      source: "unknown",
      url,
      status: "error",
      error: `Источник не поддерживается: ${describeHost(url)}`,
      photos: [],
    };
  }

  try {
    if (source === "toybytoy") {
      // allowlist ссылки проверяет сам парсер статьи; хост без www
      // нормализуем заранее.
      const article = await fetchToybytoyArticle(
        normalizeToybytoyArticleUrl(url),
      );
      return {
        source,
        url,
        status: "ok",
        name: article.title,
        description: article.description,
        photos: [],
      };
    }

    const normalized = normalizeUrl(url, source);
    const scraper = getScraper(source);

    // Страница-линейка (YouLoveIt): адаптер умеет отдавать несколько товаров.
    // Каждый вариант получает свои фото; первый остаётся основным.
    if (typeof scraper.fetchMany === "function") {
      const items = await scraper.fetchMany(normalized);
      const variants: CollectedSource[] = [];
      for (const item of items) {
        const result = await processImages(item, productId, {
          register: async () => ({ productId, created: 0, image: "" }),
          trackSeen: false,
        });
        variants.push({
          source,
          url: normalized,
          status: "ok",
          name: item.name,
          description: item.description ?? "",
          photos: result.files,
        });
      }

      const [first, ...rest] = variants;
      if (!first) {
        return { source, url: normalized, status: "error", error: "Источник не вернул товаров", photos: [] };
      }
      return rest.length > 0 ? { ...first, variants } : first;
    }

    const item = await scraper.fetch(normalized);
    const result = await processImages(item, productId, {
      // Файлы грузит importer, записи галереи заводит сайт.
      register: async () => ({ productId, created: 0, image: "" }),
      trackSeen: false,
    });

    return {
      source,
      url: normalized,
      status: "ok",
      name: item.name,
      description: item.description ?? "",
      photos: result.files,
    };
  } catch (error) {
    if (error instanceof ImporterError) {
      // В лог — только сообщение и имя источника: без URL, токенов и стектрейса.
      logger.warn({ source }, error.message);
      return { source, url, status: "error", error: error.message, photos: [] };
    }

    throw error;
  }
}

function hostnameOf(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** В сообщении об ошибке — только хост: без query-параметров и токенов. */
function describeHost(rawUrl: string): string {
  return hostnameOf(rawUrl) ?? "некорректный URL";
}
