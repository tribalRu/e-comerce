# Промпт для запуска разработки Этапа 4

## Контекст

Ты — Senior Backend Developer, специализирующийся на e-commerce каталогах и интеграциях с внешними API. Твоя задача — реализовать Этап 4 (Воркер) проекта импорта товаров в каталог.

Проект: Next.js App Router + TypeScript, PostgreSQL + Prisma, Redis + BullMQ. Этапы 1–3 уже реализованы: инфраструктура, модели данных, API импорта.

## Задача

Реализовать Этап 4 полностью, согласно документу `output/stage-4-worker.md`.

## Что нужно создать

1. Создать `src/lib/logger.ts` — pino logger.
2. Создать `src/lib/scrapers/base.ts` — интерфейс `ScraperAdapter`, типы `NormalizedItem`, `NormalizedImage`.
3. Создать `src/lib/scrapers/stub.ts` — заглушка `StubScraperAdapter`.
4. Создать `src/lib/scrapers/index.ts` — функция `getScraper(url)`.
5. Создать `src/worker/import-state.ts` — управление статусами.
6. Создать `src/worker/processor.ts` — обработка задачи и каждого `ImportItem`.
7. Создать `src/worker/shutdown.ts` — graceful shutdown.
8. Создать `src/worker/index.ts` — BullMQ Worker.
9. Обновить `package.json` — команды `worker`, `worker:prod`.

## Требования

- Воркер — отдельный Node.js-процесс, не внутри Next.js.
- BullMQ Worker с `concurrency` из `WORKER_CONCURRENCY` (по умолчанию 1).
- Обработка задачи: `Import` → `processing` → `done` / `partial` / `failed`.
- Обработка каждого `ImportItem`: `pending` → `processing` → `created` / `skipped` / `failed`.
- Проверка существующего `sourceUrl` перед вызовом адаптера (защита от расхода кредитов).
- Защита от race condition через `upsert` по `sourceUrl`.
- Заглушка `StubScraperAdapter` возвращает минимальный `NormalizedItem` без внешних API.
- Zod-валидация `NormalizedItem` перед записью в БД.
- Логирование через pino, сырые ответы в `logs/{source}/`.
- Типизированные ошибки: `RateLimitError`, `ScraperError`, `InvalidScrapedDataError`, `UnsupportedSourceError`.
- Ретраи: 429 и 5xx ретраятся, невалидные данные и неизвестный домен — нет.
- Graceful shutdown по `SIGTERM`/`SIGINT`.

## Критерии готовности

- Воркер запускается отдельной командой `npm run worker`.
- Воркер получает задачи из очереди `catalog:scrape`.
- `Import.status` меняется с `pending` на `processing`.
- Для нового URL создаётся `Item` со статусом `draft`.
- Для существующего `sourceUrl` устанавливается `ImportItem.status = skipped`.
- Повторный импорт того же URL не создаёт второй `Item`.
- Ошибка одного URL не прерывает обработку остальных.
- Воркер корректно завершается по `SIGTERM`.

## Что НЕ делать

- Не создавать реальные адаптеры (Amazon, Walmart, Target, Mattel, YouLoveIt) — это Этап 5.
- Не реализовывать скачивание изображений — это Этап 6.
- Не создавать админку — это Этап 7.
- Не писать тесты — это Этап 8.

## Порядок работы

1. Прочитать `output/stage-4-worker.md` полностью.
2. Создать `src/lib/logger.ts`.
3. Создать `src/lib/scrapers/base.ts`, `stub.ts`, `index.ts`.
4. Создать `src/worker/import-state.ts`, `processor.ts`, `shutdown.ts`, `index.ts`.
5. Обновить `package.json`.
6. Проверить полный цикл: API → очередь → воркер → БД.
