# Этап 4. Воркер

## 1. Цель этапа

Создать отдельный Node.js-процесс в `mini-services/importer/src/worker/`, который обрабатывает задачи импорта. Воркер не принимает HTTP. Реальные адаптеры (Этап 5) и скачивание изображений (Этап 6) сюда не входят.

Ключевое ограничение: **воркер не пишет в БД каталога**. Он владеет только `importer.db` (`Import`, `ImportItem`) и меняет каталог исключительно через подписанный внутренний API сайта (`lib/siteApi.ts`).

## 2. Что уже есть (не пересоздавать)

- Этап 1: `lib/env.ts`, `lib/db.ts`, `lib/queue.ts`, storage, `worker/index.ts` (заготовка), скрипты `worker` и `worker:prod`.
- Этап 2b: каталог сайта и `Importer`-БД разделены; `ImportItem.productId Int?` без внешнего ключа.
- Этап 3: `enqueueImport` (jobId `import-{id}`, `attempts: 3`, exponential backoff), `lib/logger.ts`, `lib/sources`, `lib/api/errors.ts`, типы в `types/import.ts`, `lib/siteApi.ts` (`lookup`, `createDraft`, `registerImages`, `updateScrapeData`).
- Очередь: имя из `WORKER_QUEUE_NAME`, префикс из `REDIS_QUEUE_PREFIX`; воркер использует те же значения, что и API (общий код из `lib/queue.ts`/`lib/env.ts`).

## 3. Файлы

```
worker/
├── index.ts          — BullMQ Worker + запуск и восстановление (заготовку Этапа 1 дополнить)
├── processor.ts      — обработка Import и ImportItem
├── import-state.ts   — расчёт итогового статуса Import
└── shutdown.ts       — graceful shutdown
lib/scrapers/
├── base.ts           — ScraperAdapter, NormalizedItem (zod), классы ошибок
├── stub.ts           — детерминированная заглушка
└── index.ts          — getScraper(source) по SCRAPER_MODE
```

## 4. Границы ответственности

- Воркер **не** создаёт `Product` напрямую и не обращается к таблицам каталога.
- Инварианты каталога задаёт сайт в `POST /api/internal/catalog/drafts`: `status = "draft"`, `price = 0`, категория `slug = "imported"` / `name = "Импорт"`, slug из имени + хеш `sourceUrl`, `lastScrapedAt`. Воркер про них не знает и не дублирует.
- Ответ `createDraft`: `{ productId, existed }`. `existed: true` — товар с таким `sourceUrl` уже был, повторной обработки нет.
- Изображения на этом этапе не обрабатываются (Этап 6): `images` из `NormalizedItem` только валидируются.

## 5. Контракт скраперов (для Этапа 5)

- `NormalizedImage` (zod): `{ url: string; alt?: string }`.
- `NormalizedItem` (zod): `name`, `brand?`, `description?`, `originalPrice?` (number), `originalCurrency?`, `images: NormalizedImage[]`, `sourceUrl`, `source`.
- `ScraperAdapter`: `fetch(url): Promise<NormalizedItem>`.
- `getScraper(source)` возвращает адаптер; неизвестный источник — `UnsupportedSourceError`.
- `SCRAPER_MODE=stub|real` в `env.ts`. По умолчанию `stub` вне production и `real` в production. `NODE_ENV` для выбора заглушки не используется.
- Классы ошибок в `lib/scrapers/base.ts`:
  - `ScraperError` — базовая ретраибельная ошибка;
  - `RateLimitError extends ScraperError` — ретраится;
  - `InvalidScrapedDataError` — не ретраится;
  - `UnsupportedSourceError` — не ретраится.
- Реальные адаптеры — Этап 5. В `real`-режиме `getScraper` для любого источника бросает `UnsupportedSourceError` (адаптеров ещё нет).

## 6. Обработка ImportItem

1. Если `ImportItem.productId` уже известен (найден на Этапе 3) → `skipped`, адаптер не вызывать.
2. Иначе `siteApi.lookup([url])`. Сайт недоступен/5xx — ретраибельная ошибка (см. §7). Если товар найден → `skipped`, `productId` сохранить, адаптер не вызывать.
3. `getScraper(source).fetch(url)`; результат проверить zod-схемой `NormalizedItem`.
4. `siteApi.createDraft({ sourceUrl, sourceSite, name, brand, description, originalPrice, originalCurrency })`. `existed: true` → `skipped`, иначе `created`. `productId` из ответа записать в `ImportItem`.
5. Любая ошибка пишется в `ImportItem.error` коротко, без секретов и stack trace.

## 7. Ретраи и статусы

- Обрабатываются **все** `ImportItem` в `pending`/`processing`; ошибка одного не прерывает остальные.
- Повторная попытка задачи обрабатывает только `pending`/`processing`; `created`, `skipped`, `failed` не трогаются.
- Ретраибельная ошибка (`RateLimitError`, `ScraperError`, сетевая ошибка, 5xx/недоступность `siteApi`): элемент возвращается в `pending`, после цикла процессор бросает ошибку, чтобы BullMQ повторил задачу.
- Последняя попытка (`job.attemptsMade + 1 >= job.opts.attempts`): такие элементы получают `failed` и короткий `error`; задача завершается без нового броска.
- `InvalidScrapedDataError` и `UnsupportedSourceError`: сразу `failed`, без повтора.
- `Import`: `pending` → `processing` → `completed` | `failed`.
  - `completed` — есть хотя бы один `created` или `skipped`;
  - `failed` — все элементы `failed`.
- Если `Import.status` уже `failed` на старте обработки, задача завершается без работы.

## 8. Восстановление после падения

При старте воркера `Import` со статусом `pending`/`processing`, обновлённый более 2 минут назад и без активной задачи в очереди, ставится заново через `enqueueImport` с тем же `jobId`. Существующие задачи пропускаются (проверка `Queue.getJob(jobId)`), дубликатов нет.

## 9. Заглушка (`stub.ts`)

Детерминированные данные от URL:

- `fail-invalid` → `InvalidScrapedDataError`;
- `fail-ratelimit` → `RateLimitError`;
- `fail-5xx` → `ScraperError`;
- `no-price` → `NormalizedItem` без `originalPrice`/`originalCurrency`;
- обычный URL → стабильные `name`, `brand`, `description`, `originalPrice`, `originalCurrency`, `images`.

Данные не зависят от времени и случайности, чтобы проверки были воспроизводимы.

## 10. Логирование

- pino: поля `importId`, `itemId`, `source`, `status`; API-ключи, HMAC-подписи и секреты не логировать.
- Сырые ответы скраперов сохранять в `logs/{source}/`, не в INFO-логи (появится на Этапе 5).

## 11. Graceful shutdown

`SIGTERM`/`SIGINT`: перестать брать задачи, дождаться текущих, закрыть BullMQ Worker, соединения Redis и Prisma. Принудительный выход — только по таймауту.

## 12. Порядок реализации

1. `lib/scrapers/base.ts`, `stub.ts`, `index.ts`; `SCRAPER_MODE` в `env.ts`.
2. `worker/import-state.ts`, `processor.ts`.
3. `worker/shutdown.ts`, доработка `worker/index.ts` (обработчик, восстановление).
4. Проверка полного цикла с реальным Redis и запущенным сайтом.

## 13. Критерии готовности

- `bun run worker` запускается отдельно и подключается к Redis.
- POST на 3 URL → 3 черновика на сайте (`status = "draft"`, `price = 0`, категория «Импорт», `originalPrice`/`originalCurrency` из заглушки); `ImportItem.status = created` с `productId`; `Import.status = completed`.
- Повторный POST тех же URL → `skipped`, дублей нет.
- `fail-invalid` у одного элемента → у него `failed`, остальные `created`; `Import` — `completed`.
- Все элементы `fail-invalid` → `Import.status = failed`.
- `fail-ratelimit` → 3 попытки, затем `failed` только у этих элементов; остальные не перезапускаются.
- Сайт остановлен во время обработки → задача ретраится и дообрабатывается после запуска сайта.
- Redis остановлен при POST → 500, `Import.status = failed`; после старта Redis задача не появляется; воркер переживает рестарт Redis.
- Воркер остановлен при `pending`-импорте и запущен снова → импорт восстановлен и обработан.
- Черновики не видны на витрине и в публичных категориях.
- `SIGTERM` воркера во время обработки → текущая задача дожидается, соединения закрыты.
- `tsc --noEmit`, `eslint`, `next build` importer; `bun run redis:smoke`.
