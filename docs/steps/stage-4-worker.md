# Этап 4. Воркер

## 1. Цель этапа

Создать отдельный Node.js-процесс в `mini-services/importer/src/worker/`, который обрабатывает задачи импорта. Воркер не принимает HTTP. Реальные адаптеры (Этап 5) и скачивание изображений (Этап 6) сюда не входят.

## 2. Что уже есть (не пересоздавать)

- Этап 1: `lib/env.ts`, `lib/db.ts`, `lib/queue.ts`, storage, `worker/index.ts` (заготовка), скрипты `worker` и `worker:prod`.
- Этап 3: `enqueueImport`, `lib/logger.ts`, `lib/sources`, `lib/api/errors.ts`, типы в `types/import.ts`.
- Очередь: имя из `WORKER_QUEUE_NAME`, префикс из `REDIS_QUEUE_PREFIX`; воркер использует те же значения, что и API (общий код из `lib/queue.ts`/`lib/env.ts`).

## 3. Файлы

worker/
├── index.ts          — BullMQ Worker (заготовку Этапа 1 дополнить)
├── processor.ts      — обработка Import и ImportItem
├── import-state.ts   — расчёт итогового статуса Import
└── shutdown.ts       — graceful shutdown
lib/scrapers/
├── base.ts           — ScraperAdapter, NormalizedItem (zod), классы ошибок
├── stub.ts           — заглушка (только при NODE_ENV !== "production")
└── index.ts          — getAdapter(source)

Если `logger.ts` ещё нет, создать (pino, без секретов).

## 4. BullMQ Worker

- `concurrency` из `WORKER_CONCURRENCY`.
- Задача: `{ importId: number }`, `jobId = import-{id}`.
- Опции повторов берутся из задачи (`attempts: 3`, exponential backoff).
- `Import`: `pending` → `processing` → `completed` | `failed`.
  - `completed`: хотя бы один `ImportItem` в `created` или `skipped`.
  - `failed`: все `ImportItem` в `failed`.
- `ImportItem`: `pending` → `processing` → `created` | `skipped` | `failed`.
- Повторная обработка (retry задачи) обрабатывает только `ImportItem` в `pending` или `processing`; уже `created`, `skipped`, `failed` не трогать.

## 5. Обработка ImportItem

1. Найти `Product` по `sourceUrl`. Есть: `status = skipped`, `productId` = его id, адаптер не вызывать.
2. Иначе `getAdapter(source).fetch(url)`, результат проверить zod-схемой `NormalizedItem`.
3. Создать `Product` через `create` (не `upsert`, чтобы не перезаписать существующий):
   - `status = "draft"`, `sourceUrl`, `sourceSite`, `lastScrapedAt = now`
   - `name`, `brand`, `originalPrice`, `originalCurrency`, `description` (`""`, если нет) — из скрапера
   - `price = 0` (заглушка; заполняет администратор, импорт `price` не трогает, валюту не конвертирует)
   - `image = ""` (заполнит Этап 6), `stock = 0`, `featured = false`
   - `categoryId` — служебная категория `slug = "imported"`, `name = "Импорт"` (upsert категории)
   - `slug` — из `name` плюс короткий хеш `sourceUrl`; при конфликте другой суффикс
4. `ImportItem.status = created`, `productId` = id нового `Product`.
5. Гонка: ошибка Prisma P2002 по `sourceUrl` → `skipped`, а не `failed`.
6. Другие ошибки: `status = failed`, `error` — короткое сообщение без секретов и stack trace. Ошибка одного элемента не прерывает остальные.

## 6. Адаптеры

- `ScraperAdapter`: `fetch(url): Promise<NormalizedItem>`.
- `NormalizedItem` (zod): `name`, `brand?`, `description?`, `originalPrice?`, `originalCurrency?`, `images[]`, `sourceUrl`, `source`.
- `StubScraperAdapter` возвращает минимальный `NormalizedItem`; включается только при `NODE_ENV !== "production"`.
- Реальные адаптеры — Этап 5.

## 7. Логирование

- pino: поля `importId`, `itemId`, `source`, `status`; API-ключи не логировать.
- Сырые ответы скраперов сохранять в `logs/{source}/`, не в INFO-логи.

## 8. Ошибки

- `RateLimitError`, `ScraperError` — пробросить, BullMQ повторит попытку.
- `InvalidScrapedDataError`, `UnsupportedSourceError` — `failed` без повтора.

## 9. Graceful shutdown

SIGTERM/SIGINT: перестать принимать задачи, дождаться текущих, закрыть BullMQ Worker, соединения Redis и Prisma.

## 10. Порядок реализации

1. `logger.ts` (если нет).
2. `scrapers/base.ts`, `stub.ts`, `index.ts`.
3. `worker/processor.ts`, `import-state.ts`, `shutdown.ts`, `index.ts`.
4. Проверка полного цикла.

## 11. Критерии готовности

- `bun run worker` запускается отдельно и подключается к Redis.
- POST на 3 URL создаёт 3 `Product` со `status = "draft"`, `price = 0`, категорией «Импорт», `originalPrice` и `originalCurrency` из заглушки.
- Повторный POST тех же URL даёт `skipped`, дублей нет.
- Ошибка одного URL (заглушка бросает `InvalidScrapedDataError`) даёт `failed` у него; остальные `created`; `Import` — `completed`.
- Если все элементы `failed`: `Import.status = failed`.
- `RateLimitError` ведёт к повторам (до 3 попыток).
- Импортированные черновики не видны на витрине.
- Graceful shutdown работает.