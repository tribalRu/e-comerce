import { env } from "../env";
import { SOURCE_DOMAINS } from "../sources";
import {
  ProviderNotConfiguredError,
  UnsupportedSourceError,
  type ScraperAdapter,
} from "./base";
import { MattelScraperAdapter } from "./mattel";
import { StubScraperAdapter } from "./stub";

/**
 * Фабрика адаптеров источника.
 *
 * SCRAPER_MODE=stub — детерминированная заглушка (dev, проверки Этапа 4).
 * SCRAPER_MODE=real — настоящие адаптеры. Этап 5a реализует только Mattel
 * (Firecrawl); Amazon, Walmart и Target ждут Этапа 5b (Crawlbase) и пока
 * получают адаптер, который сразу бросает ProviderNotConfiguredError.
 */

export * from "./base";
export { FirecrawlClient } from "./firecrawl";
export { parseMattelPage } from "./mattel";

const stubAdapter = new StubScraperAdapter();

/** Адаптер ненастроенного источника: нересурсная ошибка без повторов. */
class NotConfiguredScraperAdapter implements ScraperAdapter {
  private readonly message: string;

  constructor(source: string) {
    this.message =
      source === "youloveit"
        ? "Источник youloveit: адаптер ещё не реализован (Этап 5b)"
        : `Источник ${source}: провайдер не настроен (Этап 5b — Crawlbase)`;
  }

  async fetch(): Promise<never> {
    throw new ProviderNotConfiguredError(this.message);
  }
}

const notConfiguredAdapters = new Map<string, ScraperAdapter>();
let mattelAdapter: ScraperAdapter | null = null;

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

  let adapter = notConfiguredAdapters.get(source);
  if (!adapter) {
    adapter = new NotConfiguredScraperAdapter(source);
    notConfiguredAdapters.set(source, adapter);
  }

  return adapter;
}
