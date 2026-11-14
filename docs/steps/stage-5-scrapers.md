# Этап 5. Адаптеры скраперов

## 1. Цель этапа

Заменить `StubScraperAdapter` на реальные адаптеры в `mini-services/importer/src/lib/scrapers/`.

## 2. Файлы

```text
mini-services/importer/src/lib/scrapers/
├── base.ts
├── index.ts
├── http.ts
├── normalize.ts
├── raw-response.ts
├── amazon.ts
├── walmart.ts
├── target.ts
├── mattel.ts
└── youloveit.ts
```

## 3. Провайдеры

| Источник | Провайдер |
|---|---|
| Amazon | Crawlbase (amazon-product-details) |
| Walmart | Crawlbase |
| Target | Crawlbase (target-product-details) |
| Mattel | Firecrawl |
| YouLoveIt | Firecrawl |

## 4. NormalizedItem

```ts
interface NormalizedItem {
  title: string;
  originalPrice?: number;      // оригинальная цена (USD и т.д.)
  originalCurrency?: string;   // USD, EUR
  description?: string;
  brand?: string;
  sourceUrl: string;
  source: SourceName;
  images: NormalizedImage[];
}
```

## 5. Стратегии

- Amazon: Crawlbase `amazon-product-details` (JSON).
- Walmart: Crawlbase JSON → fallback HTML + JSON-LD + Open Graph.
- Target: Crawlbase Target Scraper JSON → fallback HTML.
- Mattel: Firecrawl → JSON-LD → Open Graph.
- YouLoveIt: Firecrawl → Open Graph → HTML.

## 6. Zod-валидация

Каждый адаптер валидирует через `normalizedItemSchema`.

## 7. Ошибки

- `RateLimitError` (429) → ретрай.
- `ScraperError` (5xx) → ретрай.
- `InvalidScrapedDataError` → без ретрая.

## 8. Сырые ответы

`logs/{source}/{timestamp}-{urlHash}.json`.

## 9. Порядок реализации

1. Создать `http.ts`, `normalize.ts`, `raw-response.ts`.
2. Создать адаптеры.
3. Обновить `index.ts`.
4. Проверить на реальных URL.

## 10. Критерии готовности

- Каждый адаптер возвращает `NormalizedItem` с `originalPrice`, `originalCurrency`.
- Zod-валидация.
- `getScraper()` корректен.
- 429 → `RateLimitError`, 5xx → `ScraperError`.
- Отсутствие цены не ломает импорт.
