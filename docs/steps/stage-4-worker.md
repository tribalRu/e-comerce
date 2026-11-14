# Этап 4. Воркер

## 1. Цель этапа

Создать отдельный Node.js-воркер в `mini-services/importer/src/worker/`.

## 2. Файлы

```text
mini-services/importer/src/
├── worker/
│   ├── index.ts
│   ├── processor.ts
│   ├── import-state.ts
│   └── shutdown.ts
├── lib/
│   ├── logger.ts
│   └── scrapers/
│       ├── base.ts
│       ├── stub.ts
│       └── index.ts
└── types/import.ts
```

## 3. BullMQ Worker

- `concurrency` из `WORKER_CONCURRENCY`.
- Очередь `catalog:scrape`.
- Обработка: `Import` → `processing` → `done`/`partial`/`failed`.
- Обработка `ImportItem`: `pending` → `processing` → `created`/`skipped`/`failed`.

## 4. Обработка ImportItem

1. Проверить `Product` по `sourceUrl`.
2. Если существует → `skipped`.
3. Если нет → вызвать адаптер, нормализовать, создать `Product` со `status = "draft"`.
4. Заполнить `originalPrice` и `originalCurrency` из скрапера.
5. НЕ трогать `price` (рубли) — заполняется вручную.
6. Защита от race condition через `upsert` по `sourceUrl`.

## 5. StubScraperAdapter

Заглушка: возвращает минимальный `NormalizedItem` с `originalPrice`, `originalCurrency`.

## 6. Логирование

pino, сырые ответы в `logs/{source}/`.

## 7. Ошибки

- `RateLimitError`, `ScraperError` → ретрай.
- `InvalidScrapedDataError`, `UnsupportedSourceError` → без ретрая.

## 8. Graceful shutdown

SIGTERM/SIGINT, закрыть BullMQ, Redis, Prisma.

## 9. Порядок реализации

1. Создать `logger.ts`.
2. Создать `scrapers/base.ts`, `stub.ts`, `index.ts`.
3. Создать `worker/*`.
4. Обновить `package.json`.
5. Проверить полный цикл.

## 10. Критерии готовности

- Воркер запускается отдельно.
- Создаёт `Product` со `status = "draft"`.
- Заполняет `originalPrice`, `originalCurrency`.
- НЕ трогает `price`.
- `skipped` для существующего `sourceUrl`.
- Повторный импорт не создаёт дубль.
- Graceful shutdown.
