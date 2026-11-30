import * as cheerio from "cheerio";
import { IMAGE_USER_AGENT } from "../images/downloader";
import { InvalidScrapedDataError, ScraperError } from "./base";
import { httpRequest, type HttpResponse } from "./http";
import { cleanText } from "./normalize";

/**
 * Разбор статей toybytoy.com — литературное русское описание куклы.
 *
 * Статьи лежат на /doll/…; это единственный путь, который берём: страницы
 * /babydoll/, /smalldoll/ и /lexicon/ — другие разделы. В текст описания
 * попадает только тело статьи: без фотографий, цены, комментариев и блока
 * «читайте также».
 */

/** Статьи о куклах — только /doll/… */
const TOYBYTOY_ORIGIN = "https://www.toybytoy.com";
const TOYBYTOY_ARTICLE_PREFIX = "/doll/";

/** Лимит описания в админке сайта — 2000 символов. */
export const MAX_ARTICLE_DESCRIPTION_LENGTH = 2000;

/** Таймаут одной попытки: обычный запрос к сайту отвечает за секунды. */
const FETCH_TIMEOUT_MS = 30_000;

/**
 * Служебные блоки статьи: начинается первый из них — дальше текста нет.
 * Обрыв делаем по первому найденному, чтобы смена разметки не вернула
 * в описание комментарии и «читайте также».
 */
const TRAILING_BLOCKS =
  ".content-footer__container, .read-also-scrolled__items, .article-rating__container, .article-comments__container";

/** Цена в конце абзаца: «... на Mattel Creations Цена: 300$». */
const PRICE_TAIL = /\s*цена:\s*[\d.,\s]*[$€£]\.?$/i;

export interface ToybytoyArticle {
  /** Заголовок статьи. */
  title: string;
  /** Текст статьи без служебных блоков, до 2000 символов. */
  description: string;
}

/** Ссылка на статью toybytoy: только https + www.toybytoy.com + /doll/… */
export function isToybytoyArticleUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }

  // Точный origin: без http и без нестандартного порта.
  if (url.origin !== TOYBYTOY_ORIGIN) return false;
  if (!url.pathname.startsWith(TOYBYTOY_ARTICLE_PREFIX)) return false;

  return url.pathname.slice(TOYBYTOY_ARTICLE_PREFIX.length).length > 0;
}

/**
 * Нормализация ссылки на статью: хост — www.toybytoy.com, схема — https.
 * Путь и query сохраняются. Админ не обязан знать про www.
 *
 * Ссылка не на статью (путь не /doll/… или хост чужой) не меняется:
 * allowlist-ошибка остаётся прежней.
 */
export function normalizeToybytoyArticleUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }

  const host = url.hostname.toLowerCase();
  if (host !== "toybytoy.com" && host !== "www.toybytoy.com") return raw;
  if (!url.pathname.startsWith(TOYBYTOY_ARTICLE_PREFIX)) return raw;

  return `${TOYBYTOY_ORIGIN}${url.pathname}${url.search}`;
}

/** Разбор HTML статьи: заголовок и текст абзацев. Чистая функция. */
export function parseToybytoyPage(html: string): ToybytoyArticle {
  if (typeof html !== "string" || html.trim() === "") {
    throw new InvalidScrapedDataError("toybytoy: пустой HTML статьи");
  }

  let $: ReturnType<typeof cheerio.load>;
  try {
    $ = cheerio.load(html);
  } catch (error) {
    throw new InvalidScrapedDataError("toybytoy: HTML не удалось разобрать", {
      cause: error,
    });
  }

  const scope = $("main").first();
  if (scope.length === 0) {
    throw new InvalidScrapedDataError("toybytoy: на странице нет блока статьи");
  }

  // Статья обрывается по первому служебному блоку: он и всё после него —
  // не текст описания (комментарии, «читайте также», рейтинг). Обрыв идёт
  // по порядку документа: предки маркера остаются (в них может лежать текст
  // до маркера), удаляется маркер и всё, что идёт после него.
  const marker = scope.find(TRAILING_BLOCKS).first();
  if (marker.length > 0) {
    const nodes = scope.find("*").toArray();
    const start = nodes.indexOf(marker[0]);
    for (const node of start >= 0 ? nodes.slice(start) : []) $(node).remove();
  }

  scope.find("picture, img, script, style, .image-block__container").remove();

  const title =
    cleanText(scope.find("h1").first().text()) ??
    cleanText($("title").first().text()) ??
    "";

  const paragraphs: string[] = [];
  scope.find("p, h2").each((_, element) => {
    const node = $(element);
    // Строка публикации (автор, дата, просмотры) — не часть статьи.
    if (node.hasClass("block-published__container")) return;

    const text = cleanText(node.html()?.replace(/<br\s*\/?>/gi, " ") ?? "");
    if (!text) return;
    // Цена из статьи не нужна: в карточке товара своя цена в рублях.
    if (/^цена[:\s]/i.test(text)) return;
    const withoutPrice = text.replace(PRICE_TAIL, "").trim();
    if (!withoutPrice) return;

    paragraphs.push(withoutPrice);
  });

  if (paragraphs.length === 0) {
    throw new InvalidScrapedDataError("toybytoy: в статье нет текста");
  }

  return {
    title,
    description: truncateToParagraphs(
      paragraphs.join("\n\n"),
      MAX_ARTICLE_DESCRIPTION_LENGTH,
    ),
  };
}

/** Сколько редиректов внутри allowlist допускаем (статья → канон. адрес). */
const MAX_REDIRECTS = 2;

/**
 * Загрузка и разбор статьи: одна попытка и ретрай на 5xx/таймаут.
 *
 * Редиректы не следуются автоматически: каждый переход проверяется по
 * allowlist, иначе запрос ушёл бы на чужой адрес (в том числе внутрь сети).
 */
export async function fetchToybytoyArticle(url: string): Promise<ToybytoyArticle> {
  if (!isToybytoyArticleUrl(url)) {
    throw new InvalidScrapedDataError(
      "Нужна ссылка на статью toybytoy.com вида https://www.toybytoy.com/doll/...",
    );
  }

  let target = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await requestArticle(target);

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new InvalidScrapedDataError(
          "Статья toybytoy недоступна: сайт перенаправил запрос без адреса",
        );
      }
      target = new URL(location, target).toString();
      if (!isToybytoyArticleUrl(target)) {
        throw new InvalidScrapedDataError(
          "Статья toybytoy недоступна: сайт перенаправил запрос на другой адрес",
        );
      }
      continue;
    }

    return parseToybytoyPage(response.body);
  }

  throw new InvalidScrapedDataError(
    "Статья toybytoy недоступна: слишком много перенаправлений",
  );
}

/** Один запрос статьи: 5xx/таймаут/сеть — одна повторная попытка. */
async function requestArticle(url: string): Promise<HttpResponse> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await httpRequest(url, {
        provider: "toybytoy",
        timeoutMs: FETCH_TIMEOUT_MS,
        redirect: "manual",
        headers: {
          "user-agent": IMAGE_USER_AGENT,
          "accept-language": "ru,en;q=0.8",
        },
        inspectResponse: (status) => {
          // Сайт отвечает 422 на несуществующий slug статьи.
          if (status === 404 || status === 422) {
            throw new InvalidScrapedDataError("Статья toybytoy не найдена");
          }
        },
      });
    } catch (error) {
      // Данные не разобрались — повтор не поможет.
      if (!(error instanceof ScraperError) || error instanceof InvalidScrapedDataError) {
        throw error;
      }
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new ScraperError("toybytoy: статья не получена");
}

/** Обрезка по границе абзаца: лишний абзац целиком не попадает в текст. */
function truncateToParagraphs(text: string, limit: number): string {
  if (text.length <= limit) return text;

  const kept: string[] = [];
  let length = 0;

  for (const paragraph of text.split("\n\n")) {
    const next = length === 0 ? paragraph.length : length + 2 + paragraph.length;
    if (next > limit) break;
    kept.push(paragraph);
    length = next;
  }

  if (kept.length === 0) return text.slice(0, limit);
  return kept.join("\n\n");
}
