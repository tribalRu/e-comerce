# Промпт для запуска разработки Этапа 5

## Контекст

Ты — Senior Backend Developer, специализирующийся на e-commerce каталогах и интеграциях с внешними API. Твоя задача — реализовать Этап 5 (Адаптеры скраперов) проекта импорта товаров в каталог.

Проект: Next.js App Router + TypeScript, PostgreSQL + Prisma, Redis + BullMQ. Этапы 1–4 уже реализованы: инфраструктура, модели данных, API импорта, воркер с заглушкой.

## Задача

Реализовать Этап 5 полностью, согласно документу `output/stage-5-scrapers.md`.

## Что нужно создать

1. Создать `src/lib/scrapers/http.ts` — общий HTTP-клиент.
2. Создать `src/lib/scrapers/normalize.ts` — функции нормализации.
3. Создать `src/lib/scrapers/raw-response.ts` — сохранение сырых ответов.
4. Создать `src/lib/scrapers/amazon.ts` — Crawlbase `amazon-product-details`.
5. Создать `src/lib/scrapers/walmart.ts` — Crawlbase Crawling API.
6. Создать `src/lib/scrapers/target.ts` — Crawlbase Target Scraper.
7. Создать `src/lib/scrapers/mattel.ts` — Firecrawl.
8. Создать `src/lib/scrapers/youloveit.ts` — Firecrawl.
9. Обновить `src/lib/scrapers/index.ts` — заменить заглушку на реальные адаптеры.

## Требования

- Каждый адаптер реализует `ScraperAdapter` с методом `scrape(url): Promise<NormalizedItem>`.
- Amazon и Walmart — Crawlbase, Target — Crawlbase Target Scraper, Mattel и YouLoveIt — Firecrawl.
- Для Amazon используется готовый парсер `amazon-product-details` (JSON).
- Для Walmart и Target — fallback: JSON → JSON-LD → Open Graph → HTML.
- Для Mattel и YouLoveIt — Firecrawl с форматами `markdown` и `html`.
- Zod-валидация результата перед возвратом.
- Типизированные ошибки: `RateLimitError`, `ScraperError`, `InvalidScrapedDataError`, `UnsupportedSourceError`.
- Ретраи: 429 и 5xx ретраятся, невалидные данные и неизвестный домен — нет.
- Сырые ответы сохраняются в `logs/{source}/`.
- `getScraper()` корректно определяет адаптер по URL.
- Секреты не попадают в логи.

## Критерии готовности

- Каждый адаптер возвращает `NormalizedItem`.
- Каждый адаптер валидирует результат через zod.
- `getScraper()` корректно определяет адаптер по URL.
- Неизвестный домен выбрасывает `UnsupportedSourceError`.
- HTTP 429 → `RateLimitError`.
- HTTP 5xx → `ScraperError`.
- Некорректный ответ → `InvalidScrapedDataError`.
- Отсутствие цены не ломает импорт.
- Отсутствие изображения не ломает импорт.

## Что НЕ делать

- Не реализовывать скачивание изображений — это Этап 6.
- Не создавать админку — это Этап 7.
- Не писать тесты — это Этап 8.

## Порядок работы

1. Прочитать `output/stage-5-scrapers.md` полностью.
2. Создать `src/lib/scrapers/http.ts`, `normalize.ts`, `raw-response.ts`.
3. Создать `src/lib/scrapers/amazon.ts`.
4. Создать `src/lib/scrapers/walmart.ts`.
5. Создать `src/lib/scrapers/target.ts`.
6. Создать `src/lib/scrapers/mattel.ts`.
7. Создать `src/lib/scrapers/youloveit.ts`.
8. Обновить `src/lib/scrapers/index.ts`.
9. Проверить каждый адаптер на реальном URL.
