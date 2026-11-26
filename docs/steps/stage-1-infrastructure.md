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
│   ├── schema.prisma          # схема сайта (каталог, корзина, заказы)
│   └── seed.ts
├── docs/
└── AGENTS.md

## 3. Базы данных и Prisma Client

- Importer использует собственную SQLite-БД (`mini-services/importer/prisma/importer.db`) только для `Import`/`ImportItem`. Каталог сайта (`Product`, `ProductImage`) живёт в БД сайта и доступен importer'у только через подписанный внутренний HTTP API.
- `DATABASE_URL=file:./dev.db` (сайт) и `IMPORTER_DATABASE_URL=file:./importer.db` (importer): Prisma разрешает путь относительно `prisma/schema.prisma`, поэтому `file:../dev.db` указывал бы не туда.
- Prisma Client генерируется из каждой схемы отдельно: сайт — из корневой `prisma/schema.prisma`, importer — из `mini-services/importer/prisma/schema.prisma` в `src/generated/prisma`.
- `src/lib/db.ts` в обоих пакетах экспортирует singleton `PrismaClient` (с учётом hot reload в dev) и при инициализации включает `PRAGMA journal_mode=WAL`. `busy_timeout` не задаётся через PRAGMA: Prisma для SQLite сама ставит 5000 мс, а переопределяется `?socket_timeout=<секунды>` в URL; для importer дополнительно `?connection_limit=1`.

## 4. Переменные окружения

Файл `.env` не коммитится, `.env.example` коммитится (без значений секретов).

DATABASE_URL=file:./dev.db

IMPORTER_DATABASE_URL=file:./importer.db?connection_limit=1&socket_timeout=5
REDIS_URL=redis://127.0.0.1:6379
REDIS_QUEUE_PREFIX=catalog
WORKER_QUEUE_NAME=scrape
WORKER_CONCURRENCY=1

STORAGE_DRIVER=local            # local | s3
LOCAL_UPLOAD_DIR=public/images/uploads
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
- Единственный источник адреса Redis — `REDIS_URL` (`redis://[:password@]host:port`); отдельных `REDIS_HOST`/`REDIS_PORT` нет. Пароль передаётся только через URL/переменные окружения и не логируется. `scripts/redis-ctl.ts` и `redis-smoke.ts` берут хост и порт из того же `REDIS_URL`.

## 5. Storage

interface Storage {
  uploadImage(buffer: Buffer, key: string, contentType?: string): Promise<void>;
  getPublicImageUrl(key: string): string;
  ping(): Promise<void>;   // бросает ошибку, если хранилище недоступно
}

- `LocalDiskStorage`: сохраняет в `LOCAL_UPLOAD_DIR` (путь относительно корня монорепо, по умолчанию `public/images/uploads`), URL `/images/uploads/{key}`. `ping()` создаёт тестовый файл, читает его, сверяет содержимое и удаляет.
- `S3Storage`: `@aws-sdk/client-s3` (не MinIO SDK), совместимость с MinIO через `S3_ENDPOINT` и `S3_FORCE_PATH_STYLE`. URL: `S3_PUBLIC_URL/{bucket}/{key}`. Бакет создаётся вручную или инфраструктурой — importer его не создаёт; `ping()` выполняет только `HeadBucket` и проверяет существование бакета и права доступа.
- Выбор реализации: `STORAGE_DRIVER` в `storage/index.ts` (singleton).
- Другие методы (`exists`, `delete`) не добавлять до Этапа 6, если они там реально понадобятся.

## 6. Скрипты (mini-services/importer/package.json)

{
  "scripts": {
    "dev": "next dev -p 3001",
    "worker": "tsx watch src/worker/index.ts",
    "worker:prod": "tsx src/worker/index.ts"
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

- Ответ: 200 `{ "status": "ok", "checks": { "sqlite": { "status": "ok", "latencyMs": N }, "redis": {...}, "storage": {...} } }`; при сбое — 503 и `"status": "error"` у проблемной проверки (ключ именно `sqlite`, а не `db`).
- Тексты ошибок, строки подключения и секреты в ответ не попадают (подробности только в pino-логах).

## 9. Production (опционально)

Если сайт деплоится без Docker, Docker Compose для importer не обязателен: достаточно pm2 или systemd для воркера и сайта. Production-сборка (`bun run build`) выполняется **на самом Debian-сервере**: только там есть нативный движок Prisma для `debian-openssl-3.0.x`, а `output: "standalone"` должен содержать движок целевой платформы. Перенос `.next` с Windows не поддерживается. В обеих схемах задан `binaryTargets = ["native", "debian-openssl-3.0.x"]`; после сборки проверьте, что `.next/standalone` содержит `libquery_engine-debian-openssl-3.0.x.so.node` (при необходимости — `outputFileTracingIncludes`).

- `bun run start` запускает `.next/standalone/server.js`, беря `PORT` и `HOSTNAME` из окружения (по умолчанию `3000` и `127.0.0.1`).
- Порты 3000 и 3001 наружу не открывать, публиковать только через reverse proxy (nginx).
- nginx закрывает внешний доступ к внутреннему API: `location /api/internal/ { return 404; }` (или `allow 127.0.0.1; deny all;`). Эндпоинты `/api/internal/catalog/*` вызываются только importer'ом по localhost.
- Секреты (`ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, `INTERNAL_API_SECRET`, `REDIS_URL` с паролем, `S3_*`) хранятся в `/etc/catalog/*.env` с правами `600` и владельцем сервисного пользователя; в репозиторий и логи не попадают.

Redis в production (Debian 13): пакет `redis-server` из репозитория Debian, `bind 127.0.0.1 -::1`, `requirepass <сильный пароль>` (в `.env`: `REDIS_URL=redis://:пароль@127.0.0.1:6379`, пароль — только в переменных окружения), `appendonly yes`, `maxmemory-policy noeviction`, `supervised systemd`. Порты 6379, 3000 и 3001 закрыты файрволом, публикация сайта — только через nginx.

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
bun run redis:start    # redis-server + keepalive (wsl.exe-сессия `sleep infinity` на стороне Windows)
bun run redis:status
bun run redis:stop     # останавливает и сервис, и keepalive
```

`scripts/redis-ctl.ts` удерживает WSL-дистрибутив живым клиентской WSL-сессией на стороне Windows (`wsl.exe -d Debian -- /bin/sleep infinity`): без открытой сессии WSL2 **приостанавливает** (suspend) VM по простою (~90–120 с), и вместе с ней пропадает проброс `127.0.0.1:6379` в Windows — Node получает `ECONNREFUSED`, хотя Redis внутри WSL работает (`redis-cli ping` → `PONG`). `[wsl2] vmIdleTimeout` в `%USERPROFILE%\.wslconfig` на WSL 3.0.5 не действует (проверено: VM всё равно засыпает), поэтому keepalive обязателен.

Keepalive должен быть именно клиентской сессией **с Windows**: процессы внутри Debian (systemd-юниты, `nohup`, `setsid`) WSL за клиентскую сессию не считает, VM засыпает вместе с ними, и проброс снова теряется. Если Redis «пропал» — выполните `bun run redis:start` (он поднимает холдер и заново проверяет PING через `127.0.0.1:6379`); `bun run redis:status` показывает состояние холдера и дистрибутива (`WSL Debian: Running`).

Смоук-тест BullMQ на настоящем Redis (7 проверок: PING/CONFIG, обработка задачи, ретраи с backoff, дубль `jobId`, `enableOfflineQueue:false`, `delay` + рестарт Redis, выживание воркера):

```text
cd mini-services/importer
bun scripts/redis-smoke.ts
```

## 11. Что не входит в этап

Схема (Этап 2), API импорта (Этап 3), воркер (Этап 4), адаптеры (Этап 5), image pipeline (Этап 6), админка (Этап 7), тесты (Этап 8).