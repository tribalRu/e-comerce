# Этап 1. Инфраструктура

## 1. Цель этапа

Создать `mini-services/importer/` — изолированный модуль импорта с собственным `package.json`, интегрированный с существующей БД (SQLite) и Prisma-схемой.

## 2. Структура

```text
e-comerce/
├── mini-services/
│   └── importer/
│       ├── package.json       # bullmq, crawlbase, firecrawl, sharp, zod, pino
│       ├── src/
│       │   ├── app/           # админка импорта (позже)
│       │   ├── lib/
│       │   │   ├── env.ts
│       │   │   ├── db.ts      # PrismaClient (общая БД)
│       │   │   ├── queue.ts
│       │   │   └── storage/
│       │   │       ├── index.ts
│       │   │       ├── local.ts
│       │   │       └── s3.ts
│       │   └── worker/
│       │       └── index.ts
│       └── tests/
├── src/                       # сайт (не трогаем)
├── prisma/
│   ├── schema.prisma          # общая схема
│   └── seed.ts
├── docs/
└── AGENTS.md
```

## 3. Важно: общая БД

`mini-services/importer/` использует **ту же SQLite БД**, что и сайт. `DATABASE_URL` указывает на один и тот же файл.

```env
DATABASE_URL=file:./dev.db
```

Prisma Client генерируется из корневой `prisma/schema.prisma` — importer его переиспользует.

## 4. Переменные окружения (mini-services/importer/.env)

```env
DATABASE_URL=file:../dev.db
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_QUEUE_PREFIX=catalog

STORAGE_DRIVER=local
LOCAL_UPLOAD_DIR=../../public/images/uploads
MINIO_ENDPOINT=
MINIO_PUBLIC_ENDPOINT=
MINIO_ACCESS_KEY=
MINIO_SECRET_KEY=
MINIO_BUCKET=catalog-images

CRAWLBASE_TOKEN=
FIRECRAWL_API_KEY=

WORKER_CONCURRENCY=1
WORKER_QUEUE_NAME=scrape
```

## 5. Storage интерфейс

```ts
interface Storage {
  uploadImage(buffer: Buffer, key: string): Promise<void>;
  getPublicImageUrl(key: string): string;
}
```

- `LocalDiskStorage` — сохраняет в `LOCAL_UPLOAD_DIR`, URL `/images/uploads/{key}`.
- `S3Storage` — MinIO bucket, URL через `MINIO_PUBLIC_ENDPOINT`.

## 6. Скрипты (mini-services/importer/package.json)

```json
{
  "scripts": {
    "dev": "next dev -p 3001",
    "worker": "tsx watch src/worker/index.ts",
    "worker:prod": "tsx src/worker/index.ts"
  }
}
```

Порт 3001 — чтобы не конфликтовать с сайтом на 3000.

## 7. Зависимости (mini-services/importer/package.json)

```json
{
  "dependencies": {
    "@prisma/client": "^6.11.1",
    "bullmq": "^5",
    "ioredis": "^5",
    "zod": "^4",
    "sharp": "^0.34",
    "pino": "^9"
  },
  "devDependencies": {
    "tsx": "^4",
    "typescript": "^5"
  }
}
```

Crawlbase и Firecrawl — через HTTP API (fetch), без SDK.

## 8. Healthcheck

`GET /api/health` в `mini-services/importer/src/app/api/health/route.ts` проверяет SQLite, Redis и Storage.

## 9. Docker Compose (только production, опционально)

Если сайт уже деплоится без Docker — Docker Compose для importer не обязателен. Достаточно systemd/pm2 для воркера.

## 10. Критерии готовности

### Локально (без Docker)
- `cd mini-services/importer && bun install`
- `bun run dev` запускает админку на 3001.
- `bun run worker` запускает воркер.
- `npx redis-local` поднимает Redis.
- `LocalDiskStorage` сохраняет в `public/images/uploads/`.
- `GET /api/health` возвращает 200.

## 11. Что не входит в этап

- Изменения схемы (Этап 2).
- API импорта (Этап 3).
- Адаптеры (Этап 5).
- Image pipeline (Этап 6).
- Админка (Этап 7).
- Тесты (Этап 8).
