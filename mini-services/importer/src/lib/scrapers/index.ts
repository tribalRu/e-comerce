import { env } from "../env";
import { SOURCE_DOMAINS } from "../sources";
import {
  ProviderNotConfiguredError,
  UnsupportedSourceError,
  type ScraperAdapter,
} from "./base";
import { MattelScraperAdapter } from "./mattel";
import { StubScraperAdapter } from "./stub";
import { YouLoveItScraperAdapter } from "./youloveit";

/**
 * Фабрика адаптеров источника.
 *
 * SCRAPER_MODE=stub — детерминированная заглушка (dev, проверки Этапа 4).
 * SCRAPER_MODE=real — настоящие адаптеры. Mattel работает через Firecrawl
 * (5a), YouLoveIt — через Python-сайдкар (5c). Amazon, Walmart и Target
 * ждут Этапа 5b (Crawlbase) и пока получают адаптер, который сразу бросает
 * ProviderNotConfiguredError.
 */

export * from "./base";
export { FirecrawlClient } from "./firecrawl";
export { parseMattelPage } from "./mattel";
export {
  YouLoveItScraperAdapter,
  checkYouLoveItRuntime,
  defaultYouLoveItPythonPath,
  defaultYouLoveItScriptPath,
} from "./youloveit";

const stubAdapter = new StubScraperAdapter();

/** Адаптер ненастроенного источника: нересурсная ошибка без повторов. */
class NotConfiguredScraperAdapter implements ScraperAdapter {
  private readonly message: string;

  constructor(source: string) {
    this.message = `Источник ${source}: провайдер не настроен (Этап 5b — Crawlbase)`;
  }

  async fetch(): Promise<never> {
    throw new ProviderNotConfiguredError(this.message);
  }
}

const notConfiguredAdapters = new Map<string, ScraperAdapter>();
let mattelAdapter: ScraperAdapter | null = null;
let youLoveItAdapter: ScraperAdapter | null = null;

export function getScraper(source: string): ScraperAdapter {
  if (!(source in SOURCE_DOMAINS)) {
    throw new UnsupportedSourceError(source);
  }

  if (env.SCRAPER_MODE !== "real") {
    return stubAdapter;
  }

  if (source === "mattel") {
    mattelAdapter ??= new MattelScraperAdapter();
    return mattelAdapter;
  }

  if (source === "youloveit") {
    youLoveItAdapter ??= new YouLoveItScraperAdapter();
    return youLoveItAdapter;
  }

  let adapter = notConfiguredAdapters.get(source);
  if (!adapter) {
    adapter = new NotConfiguredScraperAdapter(source);
    notConfiguredAdapters.set(source, adapter);
  }

  return adapter;
}
