# План внедрения: импорт товаров в каталог «КуклаМаркет»

## 1. Цель проекта

Разработать модуль импорта товаров в каталог сайта «КуклаМаркет» из внешних источников: Amazon, Walmart, Target, Mattel и YouLoveIt.

Пользователь вставляет до 5 URL за один раз. Система асинхронно получает данные товара и изображения, создаёт `Product` со `status = "draft"`, после чего администратор проверяет, заполняет `price` (рубли) вручную и публикует товар.

Массовый скрапинг не предполагается: типичный сценарий — добавление 4–5 позиций за раз.

## 2. Важно: интеграция с существующей схемой

Проект уже имеет рабочую Prisma-схему с `Product`, `Category`, `ProductImage`, `Collection`, `Cart`, `Order`, `SpecOption`, `SiteSettings`.

**Импорт НЕ создаёт новые сущности** — он пишет прямо в существующий `Product` и `ProductImage`.

Минимальные изменения в `Product`:
- `sourceUrl String? @unique`
- `sourceSite String?`
- `status String @default("draft")`
- `lastScrapedAt DateTime?`
- `originalPrice Int?` — оригинальная цена в валюте источника
- `originalCurrency String?` — валюта оригинала

**Импорт НЕ конвертирует валюту.** Поле `price` (в рублях) заполняется вручную администратором при публикации. Импорт не трогает `price`.

Сайт показывает только `Product` со `status = "published"`.

## 3. Стек

| Компонент | Технология |
|---|---|
| Фронтенд и API | Next.js App Router, TypeScript |
| База данных | SQLite + Prisma ORM (одна БД, общая схема) |
| Очередь задач | BullMQ + Redis |
| Воркер | Отдельный Node.js-процесс |
| Обработка изображений | sharp |
| Хранилище изображений | LocalDiskStorage (dev) / MinIO S3 (prod) |
| Скрапинг Amazon | Crawlbase |
| Скрапинг Walmart | Crawlbase |
| Скрапинг Target | Crawlbase Target Scraper |
| Скрапинг Mattel | Firecrawl |
| Скрапинг YouLoveIt | Firecrawl |
| Валидация | zod |
| Логирование | pino |
| Пакетный менеджер | bun |
| Модуль импорта | `mini-services/importer/` |

## 4. Архитектура

```text
Админка импорта: форма с URL
              |
              v
API: POST /api/imports
              |
              v
BullMQ: очередь scrape
              |
              v
Node.js Worker: отдельный процесс
              |
              +--> ScraperAdapter
              |       |
              |       +--> Amazon / Walmart / Target / Mattel / YouLoveIt
              |       |
              |       +--> NormalizedItem (с originalPrice, originalCurrency)
              |
              +--> Image Pipeline
              |       |
              |       +--> скачивание, sha256, WebP
              |       +--> сохранение как ProductImage
              |
              +--> SQLite (Product со status = draft)
```

## 5. Провайдеры

| Источник | Провайдер |
|---|---|
| Amazon | Crawlbase (amazon-product-details) |
| Walmart | Crawlbase |
| Target | Crawlbase (target-product-details) |
| Mattel | Firecrawl |
| YouLoveIt | Firecrawl |

## 6. Последовательность реализации

1. Инфраструктура: `mini-services/importer/`, dev без Docker, prod с Docker Compose.
2. Изменения схемы: `sourceUrl`, `sourceSite`, `status`, `lastScrapedAt`, `originalPrice`, `originalCurrency` в `Product`.
3. API импорта.
4. Воркер.
5. Адаптеры скраперов.
6. Image Pipeline.
7. Админка.
8. Тестирование.

## 7. Риски и решения

| Риск | Решение |
|---|---|
| Блокировка IP | Crawlbase и Firecrawl |
| Изменение вёрстки | Сырые ответы в логи |
| Дубли товаров | Уникальный `sourceUrl` |
| Дубли изображений | Уникальный sha256 + проверка `ProductImage.url` |
| Исчезновение изображений | Хранить у себя |
| Расход кредитов | Кэш по `sourceUrl`, `refresh` |
| Валюта | `originalPrice` + `originalCurrency` хранят оригинал, `price` в рублях — вручную |
