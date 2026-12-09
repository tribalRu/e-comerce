import { env } from "../env";
import { SOURCE_DOMAINS } from "../sources";
import {
  UnsupportedSourceError,
  type ScraperAdapter,
} from "./base";
import { AmazonScraperAdapter } from "./amazon";
import { MattelScraperAdapter } from "./mattel";
import { StubScraperAdapter } from "./stub";
import { TargetScraperAdapter } from "./target";
import { WalmartScraperAdapter } from "./walmart";
import { YouLoveItScraperAdapter } from "./youloveit";
import { DefaLucyScraperAdapter } from "./defalucy";

/**
 * Фабрика адаптеров источника.
 *
 * SCRAPER_MODE=stub — детерминированная заглушка (dev, проверки Этапа 4).
 * SCRAPER_MODE=real — настоящие адаптеры:
 *   amazon, walmart — Crawlbase со встроенным экстрактором (5b);
 *   target — Crawlbase отдаёт HTML, разбираем его сами (5b);
 *   mattel — Firecrawl (5a);
 *   youloveit — Python-сайдкар (5c).
 */

export * from "./base";
export { AmazonScraperAdapter, parseAmazonProduct } from "./amazon";
export { CrawlbaseClient, assertCrawlbaseStatus } from "./crawlbase";
export { FirecrawlClient } from "./firecrawl";
export { extractSourceCodes, mergeSourceCodes } from "./source-codes";
export { parseMattelPage } from "./mattel";
export { TargetScraperAdapter, parseTargetPage } from "./target";
export { WalmartScraperAdapter, parseWalmartProduct } from "./walmart";
export {
  YouLoveItScraperAdapter,
  checkYouLoveItRuntime,
  defaultYouLoveItPythonPath,
  defaultYouLoveItScriptPath,
  searchYouLoveIt,
} from "./youloveit";

const stubAdapter = new StubScraperAdapter();

/** Клиенты и адаптеры создаются один раз на процесс. */
const realAdapters = new Map<string, ScraperAdapter>();

export function getScraper(source: string): ScraperAdapter {
  if (!(source in SOURCE_DOMAINS)) {
    throw new UnsupportedSourceError(source);
  }

  if (env.SCRAPER_MODE !== "real") {
    return stubAdapter;
  }

  const existing = realAdapters.get(source);
  if (existing) return existing;

  const adapter = createRealAdapter(source);
  realAdapters.set(source, adapter);

  return adapter;
}

/** Настоящий адаптер источника; ключ проверяется в getScraper. */
function createRealAdapter(source: string): ScraperAdapter {
  switch (source) {
    case "amazon":
      return new AmazonScraperAdapter();
    case "walmart":
      return new WalmartScraperAdapter();
    case "target":
      return new TargetScraperAdapter();
    case "mattel":
      return new MattelScraperAdapter();
    case "youloveit":
      return new YouLoveItScraperAdapter();
    case "defalucy":
      return new DefaLucyScraperAdapter();
    default:
      throw new UnsupportedSourceError(source);
  }
}
