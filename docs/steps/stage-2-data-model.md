# Этап 2. Модель данных

## 1. Цель этапа

Создать Prisma-схему в `apps/importer/prisma/schema.prisma` с моделями `Item`, `Image`, `Import`, `ImportItem`. Выполнить миграцию, сгенерировать Prisma Client, создать zod-схемы в `packages/shared`.

## 2. Файлы

```text
apps/importer/
├── prisma/
│   ├── schema.prisma
│   └── migrations/
└── src/lib/
    └── db.ts

packages/shared/
├── src/
│   ├── types.ts
│   └── validation.ts
└── package.json
```

## 3. Модель Item

```prisma
model Item {
  id            String      @id @default(cuid())
  title         String
  price         Float?
  currency      String?
  description   String?
  brand         String?
  source        SourceName
  sourceUrl     String      @unique
  sourceItemId  String?
  status        ItemStatus  @default(draft)
  lastScrapedAt DateTime?
  createdAt     DateTime    @default(now())
  updatedAt     DateTime    @updatedAt

  images        Image[]
  importItems   ImportItem[]

  @@index([status])
  @@index([source])
  @@index([brand, title])
  @@map("items")
}
```

## 4. Модель Image

```prisma
model Image {
  id          String   @id @default(cuid())
  itemId      String
  path        String   @unique
  sha256      String   @unique
  sourceSite  SourceName
  sourceUrl   String
  isPrimary   Boolean  @default(false)
  width       Int?
  height      Int?
  sizeBytes   Int?
  mimeType    String   @default("image/webp")
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  item Item @relation(fields: [itemId], references: [id], onDelete: Cascade)

  @@index([itemId])
  @@map("images")
}
```

## 5. Модель Import

```prisma
model Import {
  id          String        @id @default(cuid())
  urls        String[]
  status      ImportStatus  @default(pending)
  errors      Json?
  startedAt   DateTime?
  finishedAt  DateTime?
  createdAt   DateTime      @default(now())
  updatedAt   DateTime      @updatedAt

  items ImportItem[]

  @@index([status])
  @@map("imports")
}
```

## 6. Модель ImportItem

```prisma
model ImportItem {
  id           String            @id @default(cuid())
  importId     String
  url          String
  source       SourceName
  status       ImportItemStatus  @default(pending)
  itemId       String?
  error        String?
  attempts     Int               @default(0)
  startedAt    DateTime?
  finishedAt   DateTime?
  createdAt    DateTime          @default(now())
  updatedAt    DateTime          @updatedAt

  import Import  @relation(fields: [importId], references: [id], onDelete: Cascade)
  item   Item?   @relation(fields: [itemId], references: [id], onDelete: SetNull)

  @@unique([importId, url])
  @@index([importId])
  @@map("import_items")
}
```

## 7. Enum-типы

```prisma
enum SourceName {
  amazon
  walmart
  target
  mattel
  youloveit
}

enum ItemStatus {
  draft
  published
  archived
}

enum ImportStatus {
  pending
  processing
  done
  partial
  failed
}

enum ImportItemStatus {
  pending
  processing
  created
  skipped
  failed
}
```

## 8. Zod-схемы (packages/shared)

```ts
// packages/shared/src/validation.ts
import { z } from "zod";

export const normalizedImageSchema = z.object({
  url: z.string().url(),
  isPrimary: z.boolean().default(false),
});

export const normalizedItemSchema = z.object({
  title: z.string().min(1),
  price: z.number().nonnegative().optional(),
  currency: z.string().length(3).optional(),
  description: z.string().optional(),
  brand: z.string().optional(),
  sourceUrl: z.string().url(),
  source: z.enum(["amazon", "walmart", "target", "mattel", "youloveit"]),
  images: z.array(normalizedImageSchema).default([]),
});

export const importRequestSchema = z.object({
  urls: z.array(z.string().url()).min(1).max(5),
});
```

## 9. Порядок реализации

1. Создать `apps/importer/prisma/schema.prisma`.
2. Выполнить `npx prisma migrate dev --name init`.
3. Выполнить `npx prisma generate`.
4. Создать `packages/shared/src/types.ts` и `validation.ts`.
5. Проверить через Prisma Studio.

## 10. Критерии готовности

- Миграция выполняется без ошибок.
- Prisma Client сгенерирован.
- Таблицы `items`, `images`, `imports`, `import_items` созданы.
- Уникальные индексы: `Item.sourceUrl`, `Image.sha256`, `Image.path`, `ImportItem(importId, url)`.
- Связи и каскадные удаления настроены.
- Zod-схемы в `packages/shared`.
