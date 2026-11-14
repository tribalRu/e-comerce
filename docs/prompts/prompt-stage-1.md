# Промпт для запуска разработки Этапа 1

## Контекст

Ты — senior full-stack разработчик. Твоя задача — реализовать Этап 1 (Инфраструктура) проекта импорта товаров в каталог.

Проект: Next.js App Router + TypeScript, PostgreSQL + Prisma, Redis + BullMQ, MinIO для хранения изображений, отдельный Node.js-воркер.

Массовый скрапинг не предполагается: пользователь добавляет 4–5 позиций за раз. Скрапинг будет через Crawlbase (Amazon, Walmart, Target) и Firecrawl (Mattel, YouLoveIt) — но на этом этапе внешние API не вызываются.

## Задача

Реализовать Этап 1 полностью, согласно документу `output/stage-1-infrastructure.md`.

## Что нужно создать

1. Инициализировать Next.js-проект с TypeScript (App Router).
2. Создать `docker-compose.yml` с 5 сервисами: `web`, `worker`, `postgres`, `redis`, `minio`.
3. Создать `.env.example` со всеми переменными (без `SCRAPERAPI_KEY` — Target идёт через Crawlbase).
4. Создать `Dockerfile` с multi-stage build для `web` и `worker`.
5. Создать базовую структуру `src/`:
   - `src/app/api/health/route.ts` — healthcheck endpoint;
   - `src/lib/env.ts` — zod-валидация переменных окружения;
   - `src/lib/db.ts` — Prisma client singleton;
   - `src/lib/queue.ts` — BullMQ очередь `scrape`;
   - `src/lib/storage.ts` — MinIO/S3 клиент;
   - `src/worker/index.ts` — базовый воркер.
6. Создать `prisma/schema.prisma` (пустая, без моделей — модели будут в Этапе 2).
7. Настроить `package.json` со скриптами: `dev`, `build`, `start`, `worker`, `worker:prod`, `db:migrate`, `db:deploy`, `db:studio`.
8. Настроить `.gitignore` (`.env`, `node_modules`, `logs/`, `.next`).
9. Настроить `.dockerignore`.

## Требования

- Использовать `npm` как пакетный менеджер.
- Базовый образ Docker: `node:22-alpine`.
- Multi-stage build: `deps` → `builder` → `runner`.
- Воркер — отдельный контейнер, не внутри Next.js.
- Healthcheck для PostgreSQL, Redis, MinIO.
- Bucket `catalog-images` создаётся автоматически.
- Все обязательные переменные валидируются через zod при старте.
- `GET /api/health` проверяет PostgreSQL, Redis, MinIO и возвращает 200 или 503.
- Воркер на этом этапе только логирует получение задачи из очереди.
- Воркер корректно завершается по `SIGTERM`/`SIGINT`.
- `.env` не попадает в Git.
- Секреты не логируются.

## Переменные окружения

```env
NODE_ENV=development
APP_URL=http://localhost:3000

POSTGRES_HOST=postgres
POSTGRES_PORT=5432
POSTGRES_USER=catalog
POSTGRES_PASSWORD=change-me
POSTGRES_DB=catalog
DATABASE_URL=postgresql://catalog:change-me@postgres:5432/catalog?schema=public

REDIS_HOST=redis
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_QUEUE_PREFIX=catalog

MINIO_ENDPOINT=http://minio:9000
MINIO_PUBLIC_ENDPOINT=http://localhost:9000
MINIO_REGION=us-east-1
MINIO_ACCESS_KEY=change-me
MINIO_SECRET_KEY=change-me
MINIO_BUCKET=catalog-images

CRAWLBASE_TOKEN=
FIRECRAWL_API_KEY=

WORKER_CONCURRENCY=1
WORKER_QUEUE_NAME=scrape
```

## Зависимости

```json
{
  "dependencies": {
    "@prisma/client": "^6",
    "bullmq": "^5",
    "ioredis": "^5",
    "zod": "^3",
    "sharp": "^0.33",
    "@aws-sdk/client-s3": "^3",
    "pino": "^9"
  },
  "devDependencies": {
    "prisma": "^6",
    "tsx": "^4",
    "typescript": "^5",
    "@types/node": "^22"
  }
}
```

## Критерии готовности

- `docker compose up -d` поднимает все 5 сервисов без ошибок.
- Next.js доступен на `http://localhost:3000`.
- PostgreSQL доступен, база `catalog` создана.
- Redis доступен.
- MinIO доступен на `http://localhost:9000`, консоль на `http://localhost:9001`.
- Bucket `catalog-images` создан автоматически.
- `curl http://localhost:3000/api/health` возвращает 200 и статус `ok` для всех сервисов.
- Воркер запускается отдельной командой `npm run worker`.
- Воркер корректно завершается по `SIGTERM`.
- `.env` не попадает в Git.
- Все обязательные переменные валидируются при старте.

## Что НЕ делать

- Не создавать Prisma-модели `Item`, `Image`, `Import`, `ImportItem` — это Этап 2.
- Не создавать `POST /api/imports` — это Этап 3.
- Не создавать адаптеры скраперов — это Этап 5.
- Не реализовывать скачивание изображений — это Этап 6.
- Не создавать админку — это Этап 7.
- Не писать тесты — это Этап 8.
- Не вызывать внешние API (Crawlbase, Firecrawl) — на этом этапе они не нужны.

## Порядок работы

1. Прочитать `output/stage-1-infrastructure.md` полностью.
2. Создать структуру проекта.
3. Создать `docker-compose.yml`, `.env.example`, `Dockerfile`.
4. Создать базовые модули `src/lib/`.
5. Создать `GET /api/health`.
6. Создать базовый `src/worker/index.ts`.
7. Проверить запуск через `docker compose up -d`.
8. Проверить healthcheck.
9. Проверить запуск воркера.

## Формат ответа

После реализации предоставь:

- список созданных файлов;
- содержимое `docker-compose.yml`;
- содержимое `.env.example`;
- содержимое `Dockerfile`;
- содержимое `src/lib/env.ts`;
- содержимое `src/lib/queue.ts`;
- содержимое `src/lib/storage.ts`;
- содержимое `src/app/api/health/route.ts`;
- содержимое `src/worker/index.ts`;
- команды для запуска и проверки.
