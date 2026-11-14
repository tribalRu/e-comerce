# Этап 2. Изменения схемы Prisma

## 1. Цель этапа

Добавить минимальные поля в существующий `Product` для поддержки импорта. Не создавать новые модели. Не конвертировать валюту — хранить оригинальную цену отдельно.

## 2. Изменения в `prisma/schema.prisma`

В модель `Product` добавить:

```prisma
sourceUrl      String?   @unique
sourceSite     String?
status         String    @default("draft")
lastScrapedAt  DateTime?
originalPrice  Int?      // оригинальная цена в валюте источника (например, USD)
originalCurrency String? // USD, EUR и т.д.
```

## 3. Пояснение

- `sourceUrl` — уникальный, для идемпотентности.
- `sourceSite` — `amazon` | `walmart` | `target` | `mattel` | `youloveit`.
- `status` — `draft` | `published`; сайт показывает только `published`.
- `lastScrapedAt` — для `refresh`.
- `originalPrice` — цена в валюте источника (не конвертируется).
- `originalCurrency` — валюта оригинальной цены.

Поле `price` (в рублях) заполняется вручную администратором при публикации. Импорт не трогает `price`.

## 4. Миграция

```bash
npx prisma migrate dev --name add_import_fields
npx prisma generate
```

## 5. Важно: существующие товары

После миграции существующие `Product` получат `status = "draft"`. Нужно:
- либо изменить дефолт на `published` и `draft` ставить только при импорте;
- либо выполнить `UPDATE Product SET status = 'published'` для существующих.

Рекомендация: изменить дефолт на `published`.

## 6. Критерии готовности

- Миграция выполняется без ошибок.
- Поля добавлены в `Product`.
- Существующие товары не сломались.
- Сайт продолжает показывать каталог.
- `originalPrice` и `originalCurrency` хранят оригинал, `price` — рубли, заполняется вручную.
