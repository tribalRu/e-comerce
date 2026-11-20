# Этап 3. API импорта

## 1. Цель этапа

Создать защищённый API запуска импорта: `POST /api/imports` и `GET /api/imports/[id]` в `mini-services/importer/src/app/api/imports/`.

API не скрапит: валидирует URL, создаёт `Import` и `ImportItem`, ставит задачу в очередь. Обработку делает воркер (Этап 4).

## 2. Что уже есть (Этап 1, не пересоздавать)

- `src/lib/env.ts` (валидация env), `src/lib/db.ts` (Prisma Client importer'а), `src/lib/queue.ts` (подключение BullMQ), storage.
- Очередь: имя из `WORKER_QUEUE_NAME`, префикс из `REDIS_QUEUE_PREFIX`; Redis-подключение берётся из `REDIS_URL`, уже настроенного в `env.ts`/`queue.ts`.
- Модели `Import` (`id Int`, `status`, `totalItems`, `createdAt`, `updatedAt`) и `ImportItem` (`id Int`, `importId`, `url`, `source`, `status`, `productId Int?`, `error String?`, `@@unique([importId, url])`) находятся в собственной схеме importer (`mini-services/importer/prisma/schema.prisma`, БД `importer.db`); в схеме сайта их нет.
- В основном сайте есть админская авторизация: cookie `km_admin`, `src/lib/admin-auth.ts`, `ADMIN_SESSION_SECRET` (для UI сайта). Importer эту cookie больше не проверяет: доступ к его API — только по HMAC-подписи.
- Перед написанием роутов сверяйтесь с документацией Next.js: https://nextjs.org/docs (в Route Handlers `params` — Promise). Читать `node_modules/next/dist/docs/` не требуется.

## 3. Файлы

Новые:
- `src/lib/validation/import.ts` — zod-схема запроса
- `src/lib/sources/index.ts` — `detectSource`, `normalizeUrl`
- `src/lib/api/errors.ts` — типизированные ошибки, `toErrorResponse`
- `src/lib/internal-auth.ts` — проверка HMAC-подписи запроса
- `src/lib/logger.ts` — pino (только если ещё нет)
- `src/types/import.ts` — `ScrapeJobData`, `ImportItemResult`, типы ответов
- `src/app/api/imports/route.ts` — POST
- `src/app/api/imports/[id]/route.ts` — GET

Изменяются:
- `src/lib/queue.ts` — добавить `enqueueImport(importId)`, существующее подключение и имена не менять
- `src/lib/siteApi.ts` — подписанный клиент каталога сайта (`lookup`, `createDraft`, `registerImages`, `updateScrapeData`)
- `src/lib/env.ts` — `INTERNAL_API_SECRET` (обязательный, ≥ 32 символов) и `SITE_INTERNAL_URL`; `ADMIN_SESSION_SECRET` у importer отсутствует
- `.env.example` — `INTERNAL_API_SECRET` без значения, `SITE_INTERNAL_URL`

## 4. Авторизация

- Оба эндпоинта доступны только по HMAC-подписи (`src/lib/internal-auth.ts`).
- Заголовки `X-Internal-Timestamp` и `X-Internal-Signature`; подпись —
  `HMAC-SHA256(INTERNAL_API_SECRET, "${timestamp}.${METHOD}.${pathname}${search}.${sha256hex(body)}")`.
- Окно ±60 секунд, сравнение `timingSafeEqual`, тело читается сырым текстом
  (лимит 64 КБ → 413), подпись проверяется до `JSON.parse`.
- Нет подписи, она неверна или просрочена — 401. `INTERNAL_API_SECRET` не
  задан — 503. `GET /api/health` остаётся без подписи.
- Cookie `km_admin` и проверка `Origin` в importer не используются: браузер
  ходит только на роуты сайта `/api/importer/*`, а те подписывают запрос.

## 5. POST /api/imports

Запрос: `{ "urls": ["https://..."] }`.

1. Проверка подписи (`readSignedBody`).
2. Разбор JSON (невалидный: 400), zod: 1–5 URL, trim, только http/https, до 2048 символов.
3. Для каждого URL: `detectSource` → `normalizeUrl`.
4. Дубликаты после нормализации: 400.
5. Существующие товары ищутся в каталоге сайта через `siteApi.lookup(urls)` (подписанный `POST /api/internal/catalog/lookup`), а не прямым запросом к БД сайта. Для этого вызова — `timeoutMs: 2000`, `maxAttempts: 1`: недоступность сайта не должна задерживать постановку в очередь. Если сайт не ответил, `Import` создаётся с `productId = null`, ответ всё равно 201; дубликаты определит воркер (ретраи — только у воркера).
6. Одна транзакция: `Import` (`status = "pending"`, `totalItems` = число URL) и вложенные `ImportItem` (`status = "pending"`).
7. После записи: `enqueueImport(importId)`.
8. Очередь недоступна: `Import.status = "failed"`, все `ImportItem` в `failed` с `error = "Очередь недоступна"`, ответ 500 с общим сообщением.

Ответ 201:
{ "importId": 1, "status": "pending", "totalItems": 2,
  "items": [{ "id": 1, "url": "...", "source": "amazon", "status": "pending", "productId": null }] }

Если все URL уже в каталоге, `Import` всё равно создаётся и ставится в очередь (воркер выставит `skipped`).

## 6. GET /api/imports/[id]

- Проверка подписи. `id` — положительное целое, иначе 400. Не найден: 404.
- Ответ 200: `{ id, status, totalItems, createdAt, updatedAt, items: [{ id, url, source, status, productId, error }] }`.

## 7. Источник и нормализация

`detectSource` сравнивает hostname строго: `host === domain` или `host.endsWith("." + domain)`. `includes` запрещён.

| Домен | Источник |
|---|---|
| amazon.com | amazon |
| walmart.com | walmart |
| target.com | target |
| mattel.com (включая shop.mattel.com) | mattel |
| youloveit.com | youloveit |

Короткие ссылки (`amzn.to`, `a.co`) и неизвестные домены: `UnsupportedSourceError` (400).

`normalizeUrl`: убрать hash и трекинговые параметры (`utm_*`, `ref`, `tag`, `fbclid`, `gclid`), hostname в нижний регистр. Amazon: ASIN из `/dp/` или `/gp/product/` → `https://www.amazon.com/dp/<ASIN>`; без ASIN: 400. Результат используется как `Product.sourceUrl` и `ImportItem.url`.

## 8. Очередь

- `enqueueImport(importId)`: `queue.add("import", { importId }, { jobId: "import-" + importId, attempts: 3, backoff: { type: "exponential", delay: 5000 }, removeOnComplete: 100, removeOnFail: 500 })`.
- Имена очереди и `jobId` без двоеточия (BullMQ не допускает его в пользовательских именах).

## 9. Ошибки

| Код | Причина |
|---|---|
| 400 | невалидный JSON/URL, больше 5 URL, дубликат, неизвестный домен, короткая ссылка, Amazon без ASIN, нечисловой id |
| 401 | нет подписи, неверная или просроченная подпись |
| 404 | несуществующий importId |
| 413 | тело запроса больше 64 КБ |
| 503 | `INTERNAL_API_SECRET` не задан |
| 500 | ошибка БД или очереди |

Формат: `{ "error": { "code", "message" } }`. Stack trace, SQL, строки подключения и секреты в ответ не попадают.

## 10. Требования

- TypeScript strict, zod для всех внешних данных, pino без секретов и без полных URL с токенами.
- Скрапинг в API не выполняется, Crawlbase и Firecrawl не вызываются.
- `Product` не создаётся и не изменяется; публикации нет.

## 11. Порядок реализации

1. `errors.ts`, `auth.ts`, `logger.ts` (если нет).
2. `sources/index.ts`, `validation/import.ts`, `types/import.ts`.
3. `enqueueImport` в существующем `queue.ts`.
4. POST и GET.
5. Проверка по критериям.

## 12. Критерии готовности

- Без подписи: 401; неверная подпись: 401; просроченная подпись: 401;
  подпись от другого пути: 401; cookie `km_admin` доступа не даёт.
- 1 и 5 валидных URL: 201.
- 400: 6 URL, пустой массив, невалидный JSON, не-URL, дубликат (в том числе с разными `utm`), неизвестный домен, `evilamazon.com`, `amzn.to`, Amazon без ASIN.
- URL существующего `Product`: 201, `ImportItem.productId` заполнен.
- GET существующего id: 200; несуществующего: 404; `abc`: 400.
- В Redis есть задача `import-{id}` в очереди из `WORKER_QUEUE_NAME` с префиксом `REDIS_QUEUE_PREFIX`.
- Redis остановлен: 500, `Import.status = "failed"`, без утечки деталей.
- `Product` не создаётся и не меняется.
- `tsc --noEmit`, eslint и сборка importer без новых ошибок.