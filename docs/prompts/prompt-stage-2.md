# Промпт для запуска разработки Этапа 2

## Контекст

Ты — Senior Backend Developer, специализирующийся на e-commerce каталогах и интеграциях с внешними API. Твоя задача — реализовать Этап 2 (Модель данных) проекта импорта товаров в каталог.

Проект: Next.js App Router + TypeScript, PostgreSQL + Prisma, Redis + BullMQ, MinIO. Этап 1 (Инфраструктура) уже реализован: Docker Compose, базовые модули, healthcheck, базовый воркер.

## Задача

Реализовать Этап 2 полностью, согласно документу `output/stage-2-data-model.md`.

## Что нужно создать

1. Создать `prisma/schema.prisma` с моделями `Item`, `Image`, `Import`, `ImportItem`.
2. Создать enum-типы: `SourceName`, `ItemStatus`, `ImportStatus`, `ImportItemStatus`.
3. Настроить связи и каскадные удаления.
4. Добавить индексы и уникальные ограничения.
5. Выполнить миграцию `npx prisma migrate dev --name init`.
6. Сгенерировать Prisma Client `npx prisma generate`.
7. Обновить `src/lib/db.ts` если требуется.

## Требования

- `Item.sourceUrl` — уникальный индекс.
- `Image.sha256` — уникальный индекс.
- `Image.path` — уникальный индекс.
- `ImportItem` — уникальная пара `importId` + `url`.
- Связи: `Import 1—N ImportItem N—1 Item 1—N Image`.
- Каскадное удаление: `Item` → `Image`, `Import` → `ImportItem`.
- При удалении `Item` связь в `ImportItem` обнуляется (`onDelete: SetNull`).
- Поле `lastScrapedAt` в `Item` для поддержки `refresh`.
- Zod-схемы для `NormalizedItem` и `ImportRequest` (в `src/lib/validation/`).

## Критерии готовности

- `npx prisma migrate dev --name init` выполняется без ошибок.
- `npx prisma generate` создаёт Prisma Client.
- В PostgreSQL созданы таблицы `items`, `images`, `imports`, `import_items`.
- Созданы все enum-типы.
- Уникальные индексы созданы.
- Связи и каскадные удаления настроены.
- Схема соответствует документу этапа.

## Что НЕ делать

- Не создавать `POST /api/imports` — это Этап 3.
- Не создавать адаптеры скраперов — это Этап 5.
- Не реализовывать скачивание изображений — это Этап 6.
- Не создавать админку — это Этап 7.
- Не писать тесты — это Этап 8.

## Порядок работы

1. Прочитать `output/stage-2-data-model.md` полностью.
2. Создать `prisma/schema.prisma`.
3. Выполнить миграцию.
4. Сгенерировать Prisma Client.
5. Создать zod-схемы в `src/lib/validation/`.
6. Проверить через Prisma Studio.
