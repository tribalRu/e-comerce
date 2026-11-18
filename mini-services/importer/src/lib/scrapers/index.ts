import { env } from "../env";
import { SOURCE_DOMAINS } from "../sources";
import { UnsupportedSourceError, type ScraperAdapter } from "./base";
import { StubScraperAdapter } from "./stub";

/**
 * Фабрика адаптеров источника.
 *
 * SCRAPER_MODE=stub — детерминированная заглушка (dev, проверки Этапа 4).
 * SCRAPER_MODE=real — настоящие адаптеры; появятся на Этапе 5, поэтому пока
 * любой источник для них неподдерживаемый.
 */

export * from "./base";

const stubAdapter = new StubScraperAdapter();

export function getScraper(source: string): ScraperAdapter {
  if (!(source in SOURCE_DOMAINS)) {
    throw new UnsupportedSourceError(source);
  }

  if (env.SCRAPER_MODE === "real") {
    throw new UnsupportedSourceError(source);
  }

  return stubAdapter;
}
