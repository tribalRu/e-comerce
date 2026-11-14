# Промпт для запуска разработки Этапа 3

## Контекст

Ты — Senior Backend Developer, специализирующийся на e-commerce каталогах и интеграциях с внешними API. Твоя задача — реализовать Этап 3 (API импорта) проекта импорта товаров в каталог.

Проект: Next.js App Router + TypeScript, PostgreSQL + Prisma, Redis + BullMQ. Этапы 1–2 уже реализованы: инфраструктура, модели данных, zod-схемы.

## Задача

Реализовать Этап 3 полностью, согласно документу `output/stage-3-import-api.md`.

## Что нужно создать

1. Создать `src/lib/validation/import.ts` — zod-схема для запроса импорта.
2. Создать `src/lib/sources/index.ts` — функция `detectSource(url)`.
3. Создать `src/lib/api/errors.ts` — типизированные ошибки.
4. Создать `src/types/import.ts` — типы `ScrapeJobData`, `ImportItemResult`.
5. Создать `src/app/api/imports/route.ts` — `POST /api/imports`.
6. Создать `src/app/api/imports/[id]/route.ts` — `GET /api/imports/[id]`.

## Требования

- `POST /api/imports` принимает 1–5 URL, валидирует через zod, создаёт `Import` и `ImportItem`, добавляет задачу в BullMQ.
- `GET /api/imports/[id]` возвращает статус импорта и статус каждого `ImportItem`.
- `detectSource(url)` определяет источник по домену (amazon, walmart, target, mattel, youloveit).
- Неизвестный домен → `UnsupportedSourceError` → HTTP 400.
- Дубликат URL внутри запроса → HTTP 400.
- Существующий `sourceUrl` → создаётся `ImportItem` со ссылкой на существующий `Item`, статус `pending` (воркер потом пометит `skipped`).
- `jobId = import:{importId}` — детерминированный.
- Ошибки: 400 (валидация), 404 (не найден), 500 (БД/очередь).
- Секреты и stack traces не попадают в response.

## Критерии готовности

- `POST /api/imports` с 1–5 валидными URL возвращает 201.
- 6+ URL, невалидный URL, дубликат, неизвестный домен → 400.
- `GET /api/imports/[id]` с существующим id → 200.
- Несуществующий id → 404.
- Задача появляется в BullMQ с `jobId = import:{importId}`.

## Что НЕ делать

- Не создавать адаптеры скраперов — это Этап 5.
- Не реализовывать скачивание изображений — это Этап 6.
- Не создавать админку — это Этап 7.
- Не писать тесты — это Этап 8.

## Порядок работы

1. Прочитать `output/stage-3-import-api.md` полностью.
2. Создать `src/lib/validation/import.ts`.
3. Создать `src/lib/sources/index.ts`.
4. Создать `src/lib/api/errors.ts`.
5. Создать `src/types/import.ts`.
6. Создать `src/app/api/imports/route.ts`.
7. Создать `src/app/api/imports/[id]/route.ts`.
8. Проверить через curl/Postman.
