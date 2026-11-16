# Этап 1. Инфраструктура

## 1. Цель этапа

Создать `mini-services/importer/` — изолированный модуль импорта с собственным `package.json`, интегрированный с существующей SQLite-БД и общей Prisma-схемой. Модуль входит в Bun workspaces корня.

## 2. Структура

e-comerce/
├── package.json               # workspaces: ["mini-services/*"]
├── mini-services/
│   └── importer/
│       ├── package.json
│       ├── tsconfig.json
│       ├── src/
│       │   ├── app/           # API и админка импорта (позже)
│       │   │   └── api/health/route.ts
│       │   ├── lib/
│       │   │   ├── env.ts     # zod-валидация переменных окружения
│       │   │   ├── db.ts      # Prisma Client из корня (singleton)
│       │   │   ├── logger.ts  # pino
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

## 3. Общая БД и Prisma Client

- Importer использует ту же SQLite-БД, что и сайт.
- `DATABASE_URL=file:./dev.db`: Prisma разрешает путь относительно `prisma/schema.prisma`, поэтому `file:../dev.db` указывал бы не туда.
- Prisma Client генерируется один раз из корневой `prisma/schema.prisma`. Отдельной копии схемы или клиента в importer нет, `@prisma/client` в его `package.json` не добавляется (берётся из корневых `node_modules` через workspaces).
- `src/lib/db.ts` экспортирует singleton `PrismaClient` (с учётом hot reload в dev).

## 4. Переменные окружения

Файл `.env` не коммитится, `.env.example` коммитится (без значений секретов).

DATABASE_URL=file:./dev.db

REDIS_URL=redis://127.0.0.1:6379
REDIS_QUEUE_PREFIX=catalog
WORKER_QUEUE_NAME=scrape
WORKER_CONCURRENCY=1

STORAGE_DRIVER=local            # local | s3
LOCAL_UPLOAD_DIR=../../public/images/uploads
S3_ENDPOINT=
S3_REGION=us-east-1
S3_ACCESS_KEY=
S3_SECRET_KEY=
S3_BUCKET=catalog-images
S3_PUBLIC_URL=
S3_FORCE_PATH_STYLE=true

CRAWLBASE_TOKEN=
FIRECRAWL_API_KEY=

ADMIN_SESSION_SECRET=           # тот же, что у основного сайта

- `env.ts` валидирует переменные через zod при старте; при `STORAGE_DRIVER=s3` обязательны `S3_*`.
- Очередь: BullMQ `Queue(WORKER_QUEUE_NAME, { prefix: REDIS_QUEUE_PREFIX })`. Имена очереди и `jobId` без двоеточия; `jobId` импорта: `import-{id}`.
- Redis — только настоящий, версии **≥ 7** (в Debian 13 — 8.0.2): BullMQ опирается на блокирующие команды и списки, которые эмуляторы вроде `redis-local` не воспроизводят. Адрес пишется через `127.0.0.1`, а не `localhost`, чтобы не уходить в IPv6 (`::1`).
- Код этапов 1–3 читает `REDIS_HOST`/`REDIS_PORT` (`src/lib/env.ts`), поэтому в `.env` должны быть согласованы оба варианта: `REDIS_URL=redis://127.0.0.1:6379` и `REDIS_HOST=127.0.0.1` + `REDIS_PORT=6379`.

## 5. Storage

interface Storage {
  uploadImage(buffer: Buffer, key: string, contentType?: string): Promise<void>;
  getPublicImageUrl(key: string): string;
  ping(): Promise<void>;   // бросает ошибку, если хранилище недоступно
}

- `LocalDiskStorage`: сохраняет в `LOCAL_UPLOAD_DIR`, URL `/images/uploads/{key}`. `ping()` создаёт, читает и удаляет тестовый файл.
- `S3Storage`: `@aws-sdk/client-s3` (не MinIO SDK), совместимость с MinIO через `S3_ENDPOINT` и `forcePathStyle`. URL: `S3_PUBLIC_URL/{key}`. `ping()` выполняет `HeadBucket`.
- Выбор реализации: `STORAGE_DRIVER` в `storage/index.ts` (singleton).
- Другие методы (`exists`, `delete`) не добавлять до Этапа 6, если они там реально понадобятся.

## 6. Скрипты (mini-services/importer/package.json)

{
  "scripts": {
    "dev": "next dev -p 3001",
    "worker": "bun --watch src/worker/index.ts",
    "worker:prod": "bun src/worker/index.ts"
  }
}

Порт 3001, чтобы не конфликтовать с сайтом на 3000.

## 7. Зависимости (mini-services/importer/package.json)

dependencies: bullmq ^5, ioredis ^5, zod ^4, sharp ^0.34, pino ^9, @aws-sdk/client-s3 ^3
devDependencies: typescript ^5, @types/node

- `next`, `react`, `@prisma/client` берутся из корня (workspaces), версии не дублируются.
- Crawlbase и Firecrawl вызываются через HTTP API (fetch), SDK не используются.

## 8. Healthcheck

`GET /api/health` (`src/app/api/health/route.ts`) проверяет SQLite (`SELECT 1`), Redis (`PING`) и `storage.ping()`.

- Ответ: 200 `{ "status": "ok" }` или 503 `{ "status": "error", "checks": { "db": "ok|fail", "redis": "ok|fail", "storage": "ok|fail" } }`.
- Тексты ошибок, строки подключения и секреты в ответ не попадают (подробности только в pino-логах).

## 9. Production (опционально)

Если сайт деплоится без Docker, Docker Compose для importer не обязателен: достаточно pm2 или systemd для воркера. Порты 3000 и 3001 наружу не открывать, публиковать только через reverse proxy.

Redis в production (Debian 13): пакет `redis-server` из репозитория Debian, `bind 127.0.0.1 -::1`, `requirepass <сильный пароль>` (в `.env`: `REDIS_HOST=127.0.0.1`, `REDIS_PORT=6379`, пароль — только в переменных окружения), `appendonly yes`, `maxmemory-policy noeviction`, `supervised systemd`. Порты 6379, 3000 и 3001 закрыты файрволом, публикация сайта — только через nginx.

## 10. Критерии готовности

- `bun install` в корне ставит зависимости workspaces; сборка сайта проходит.
- `bun run dev` в `mini-services/importer` запускает сервис на 3001.
- `bun run worker` стартует воркер и подключается к настоящему Redis (`bun run redis:start`, Redis ≥ 7).
- `LocalDiskStorage` сохраняет файл в `public/images/uploads/`; `ping()` проходит для local и S3.
- `GET /api/health` возвращает 200 при доступных SQLite, Redis и Storage и 503 при сбое одного из них.
- `.env` не в git, `.env.example` в git.

### Redis в dev (WSL2 + Debian 13)

В dev используется настоящий Redis той же мажорной версии и той же ОС, что в production (Debian 13), поэтому поведение BullMQ в dev совпадает с prod. Эмулятор `redis-local` из проекта удалён: он не реализует блокирующие команды, на которых стоит BullMQ.

Требования к `/etc/redis/redis.conf`:

```text
bind 127.0.0.1 -::1
appendonly yes
maxmemory-policy noeviction
supervised systemd
```

- `maxmemory-policy noeviction` обязателен: при вытеснении ключей BullMQ теряет задачи, а не «экономит» память.
- `appendonly yes` — очередь и отложенные задачи переживают рестарт Redis.
- `bind 127.0.0.1 -::1` — Redis слушает только localhost, наружу порт не открыт.

Разовая установка (PowerShell от администратора, затем перезагрузка):

```text
wsl --install -d Debian
wsl -d Debian -u root -- apt-get update
wsl -d Debian -u root -- apt-get install -y redis-server redis-tools
wsl -d Debian -u root -- systemctl enable --now redis-server
wsl -d Debian -- redis-cli ping        # PONG
```

Ежедневный запуск — из корня репозитория:

```text
bun run redis:start    # redis-server + keepalive (`sleep infinity` в Debian)
bun run redis:status
bun run redis:stop     # останавливает и сервис, и keepalive
```

`scripts/redis-ctl.ts` удерживает WSL-дистрибутив живым фоновым `sleep infinity`: WSL2 гасит VM по простою (~75 с), и вместе с ней пропадает проброс `127.0.0.1:6379` в Windows — Node получает `ECONNREFUSED`, хотя Redis и systemd внутри WSL работают. `[wsl2] vmIdleTimeout` в `%USERPROFILE%\.wslconfig` на WSL 3.0.5 не действует (проверено: VM всё равно останавливается), поэтому keepalive обязателен. Если Redis «пропал» — разбудите VM (`wsl -d Debian -- true`) и повторите `bun run redis:start`.

Смоук-тест BullMQ на настоящем Redis (7 проверок: PING/CONFIG, обработка задачи, ретраи с backoff, дубль `jobId`, `enableOfflineQueue:false`, `delay` + рестарт Redis, выживание воркера):

```text
cd mini-services/importer
bun scripts/redis-smoke.ts
```

## 11. Что не входит в этап

Схема (Этап 2), API импорта (Этап 3), воркер (Этап 4), адаптеры (Этап 5), image pipeline (Этап 6), админка (Этап 7), тесты (Этап 8).