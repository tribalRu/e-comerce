# Этап 2. Изменения схемы данных

## 1. Цель этапа
Подготовить существующую Prisma-схему (SQLite) к импорту. Сущности Item/Image не создаются: импорт пишет в Product и ProductImage.

## 2. Новые поля Product
- sourceUrl String? @unique — защита от дублей
- sourceSite String? — amazon | walmart | target | mattel | youloveit
- status String @default("draft") — draft | published; витрина показывает только published
- lastScrapedAt DateTime?
- originalPrice Float? — цена в валюте источника, без конвертации
- originalCurrency String? — USD, EUR и т.д.
- updatedAt DateTime @default(now()) @updatedAt — меняется при любом обновлении товара, в том числе через внутренний scrape-data.

## 2a. ProductImage
- sourceUrl String? — исходная ссылка на изображение у источника.
- sha256 String? — хеш сконвертированного файла, дедупликация в рамках товара.
- @@index([sha256]).

## 3. Новые модели (БД importer, не сайта)
`Import` и `ImportItem` вынесены в отдельную схему `mini-services/importer/prisma/schema.prisma` и БД `importer.db`. В схеме сайта этих моделей нет, внешнего ключа на `Product` тоже: importer пишет каталог только через подписанный внутренний API (`/api/internal/catalog/*`).

- Import: id Int, status (pending | processing | completed | failed), totalItems Int, createdAt, updatedAt.
- ImportItem: id Int, importId (FK на Import, onDelete Cascade), url, source, status (pending | processing | created | skipped | failed), productId Int? (обычное поле без FK — id товара в БД сайта), error String?, createdAt, updatedAt. @@unique([importId, url]), @@index([productId]).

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