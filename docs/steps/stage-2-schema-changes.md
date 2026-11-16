# Этап 2. Изменения схемы данных

## 1. Цель этапа
Подготовить существующую Prisma-схему (SQLite) к импорту. Сущности Item/Image не создаются: импорт пишет в Product и ProductImage.

## 2. Новые поля Product
- sourceUrl String? @unique — защита от дублей
- sourceSite String? — amazon | walmart | target | mattel | youloveit
- status String @default("draft") — draft | published; витрина показывает только published
- lastScrapedAt DateTime?
- originalPrice Int? — цена в валюте источника, без конвертации
- originalCurrency String? — USD, EUR и т.д.

## 3. Новые модели
- Import: id Int, status (pending | processing | completed | failed), totalItems Int, createdAt, updatedAt.
- ImportItem: id Int, importId, url, source, status (pending | processing | created | skipped | failed), productId Int? (onDelete: SetNull), error String?, createdAt, updatedAt. @@unique([importId, url]).

## 4. Правила
- SQLite: enum и String[] не используются, статусы хранятся как String.
- Импорт не меняет price (рубли), его заполняет администратор.
- Валюта не конвертируется.
- Категории, коллекции, корзина и заказы не меняются.

## 5. Миграция
bunx prisma migrate dev --name add_import_models
bunx prisma generate

## 6. Данные
- Существующие товары: UPDATE Product SET status = 'published' WHERE sourceUrl IS NULL;
- В prisma/seed.ts для товаров задан status: "published".

## 7. Критерии готовности
- Миграция применена, Prisma Client сгенерирован.
- Все существующие товары имеют status = 'published', сайт показывает каталог.
- Сид создаёт опубликованные товары.
- Витрина фильтрует товары по status = 'published'.