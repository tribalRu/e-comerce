# Этап 8. Тестирование

## 0. Архитектура тестов (фактическая, после этапа 8a)

- Два проекта: `unit` (`tests/unit/**`) и `integration` (`tests/integration/**`, пустой).
- Разделение: **8a — unit** (импортёр в рамках сервиса) и **8b — интеграция** (полный цикл)
  + **сторона сайта** (`/api/internal/catalog/*` через сервер импортёра).
- Redis — локальный через `TEST_REDIS_URL` (БД SQLite — временные БД в `os.tmpdir()`).
- YouLoveIt — Python-процесс; unit-тесты для JS-адаптера проверяют его через
  «поддельный интерпретатор» (node-скрипт, выводящий нужный JSON).

## 1. Цель этапа 8a (unit)

Покрыть unit-тестами отдельные модули импортёра без воркера/очередей/сайта:
валидация, источники, внутренний auth, siteApi, скраперы (http, normalize,
firecrawl, mattel, raw, stub, youloveit), image pipeline (downloader, converter,
processImages, hash, storage), env, worker/import-state.

### Подпроекты и изоляция

```text
vitest.config.ts          — проекты: unit, integration (пустой); setupFiles: tests/setup.ts, tests/integration/setup.ts
tests/setup.ts            — падает на DATABASE_URL / IMPORTER_DATABASE_URL → prisma/dev.db, prisma/importer.db, dev.db;
                            временная БД в os.tmpdir() применением `prisma migrate deploy`; Redis-префикс catalog-test-<pid>;
                            запрет исходящих походов кроме 127.0.0.1 (fetch + mock-серверы); дефолты env
tests/integration/setup.ts — Redis-префикс catalog-test-<pid>
tests/helpers/            — mock-сервер (HTTP на 127.0.0.1 + HMAC-проверка), image-gen (sharp),
                            signed (HMAC-подписанный запрос), fixtures (фикстуры mattel),
                            items, stub-markers, network
```

### Unit-тесты (по областям)

| Область | Файлы |
|---|---|
| Валидация (`tests/unit/validation/import.test.ts`) | 1–5 URL, trim, http/https, 2048, пустой массив, не-URL, дубликаты после нормализации |
| Источники (`tests/unit/sources.test.ts`) | detectSource (5 доменов + поддомены + evilamazon/amzn.to/a.co/unknown), normalizeUrl (Amazon ASIN, tracking params, регистр) |
| Внутренний auth (`tests/unit/internal-auth.test.ts`) | подпись, ±60 с границами, тело 64 КБ, 401/413/503 (короткий секрет) |
| siteApi (`tests/unit/siteApi.test.ts`) | подпись (сервер верифицирует), ретраи 5xx, 4xx без повторов, NETWORK_ERROR |
| Скраперы — `tests/unit/scrapers/` | http (классификация, таймаут, 5 МБ), normalize, firecrawl, mattel (реальные фикстуры 1–2 МБ), raw-response, stub (маркеры), youloveit (фейковый интерпретатор) |
| Изображения — `tests/unit/images/` | downloader (Content-Type, magic bytes, SSRF, редиректы, UA/Referer), converter (webp, gif-first-frame, too_small), index/processImages (порядок, dedupe, refreshOnly/SeenImage) |
| Storage (`tests/unit/storage/index.test.ts`) | LocalDiskStorage (писать, ping, path traversal), S3Storage (HeadBucket ping, public URL), getStorage |
| Worker (`tests/unit/worker/import-state.test.ts`) | finalizeImport: completed / failed / updated=completed |
| Env (`tests/unit/env.test.ts`) | SCRAPER_MODE=stub, REDIS_QUEUE_PREFIX=catalog-test-<pid>, остальные дефолты |

### Coverage (фактическое, 8a)

Цели и фактические значения (из последнего полного прогона `bun run test:importer`):

| Область | Цель (stmt/branch) | Факт (stmt/branch) | Достаточно? |
|---|---|---|---|
| validation (`lib/validation/import.ts`) | ≥95 stmt, ≥95 branch | 100/100 | Да |
| sources (`lib/sources/index.ts`) | ≥95 branch | 100/100 | Да |
| internal-auth (`lib/internal-auth.ts`) | ≥95 stmt/branch | 100/100 | Да |
| scrapers/http | ≥85 | 93.55/85.11 | Да |
| scrapers/normalize | ≥85 | 96.10/93.42 | Да |
| scrapers/firecrawl | ≥85 | 100/86.36 | Да |
| scrapers/mattel | ≥85 | 91.85/88.46 | Да |
| scrapers/youloveit | ≥85 | 89.17/85.83 | Да |
| scrapers/stub | ≥85 | 100/100 | Да |
| scrapers/raw-response | ≥85 | 88.24/100 | Да |
| images/downloader | ≥85 | 90.95/84.92 | Да |
| images/converter | ≥85 | 100/81.25 | Нет — ветки 73/80/81 недостижимы (см. пояснения в конце) |
| images/hash | ≥85 | 100/100 | Да |
| images/index | ≥85 | 98.13/94.94 | Да |
| siteApi | ≥85 | 94.74/85.19 | Да |
| storage (local/s3/index) | soft | 100/75 | soft — ветка `if (!storage)` (повторный getStorage) |
| worker/import-state | (8b) | 0% | — |
| worker/processor.ts, worker/index.ts | (8b) | 0% | Покрываются в 8b |

Остаточные ветки без покрытия (линии):
- `scrapers/youloveit`: 153, 208, 257, 266, 317, 333, 348, 350, 410, 452, 464, 466 — платформные/spawn/закрытие/kill-ветки и редкие ветки `mapScriptError`/`childEnvironment` (детали — по v8/lcov, на данной ОС: `win32`).
- `images/converter`: 73 — тернар `error instanceof Error ? error.message : 'не удалось разобрать'` — ветка «не-Error» недостижима: sharp для всех входов (в т.ч. пустой буфер) бросает Error; 80, 81 — `metadata.width/height ?? 0` — sharp возвращает определённые width/height всегда, когда metadata() не бросает — на распознанных входах ?? 0 не возникает.
- `storage/index`: 26 — ветка `if (!storage)` (повторный `getStorage()`).

Пороги в `vitest.config.ts` — soft (warning), не блокируют CI.

### Статус прогонов (8a)

- Зелёвые прогоны: `bun run test:importer` — 3 полных зелёвых прогона — 319/319 тестов (17 файлов); shuffle-прогон — 319/319.
- Стабильность: `http.test.ts` — **0 сбоев**: repro 300 прогонов — до правки 7 сбоев/300 (loop3 — 1/60, полный прогон с shuffle — 1/318). Причина: OS выдаёт порты из WHATWG forbidden list (Node/undici — TypeError: fetch failed, cause: Error: bad port; эмпирически подтверждены порты 4190, 5060, 5061, 6666–6669, 6566, 1719 — даже без сервера: node -e fetch('http://127.0.0.1:<порт>/x') → bad port). MockServer перепривязывает, пока порт недопустим для fetch (listenBound + FORBIDDEN_PORTS — https://fetch.spec.whatwg.org/#forbidden-port; 4190 и 6566 — после эмпирической проверки). Результат после правки: **300/300 прогонов http.test.ts — 0 сбоев**; фикс — `tests/helpers/mock-server.ts`.
- Python: `pytest services/youloveit-scraper/tests` — 26 passed.

## 2. Этап 8b (интеграция + сторона сайта)

### Интеграция (`tests/integration/`) — Часть A

- `api.test.ts` — API importer: `POST /api/imports` (201 + Import pending + задача в очереди), 401 без подписи / старый timestamp / плохая подпись, 400 (пустой urls, дубликаты), `GET /api/imports` + `GET /api/imports/[id]` (404 при отсутствии), `POST /api/refresh` (201, 401 без подписи), `GET /api/health`; Redis-down — 500 + Import failed, задачи нет.
- `import-scenarios.test.ts` — полный цикл через BullMQ на FakeSite (воркер — дочерний процесс `bun src/worker/index.ts`): 3 URL → 3 created (draft, productId, originalPrice/USD); повторный POST → skipped; fail-invalid → failed у него, остальные created; все failed → Import failed; fail-ratelimit — задача повторяется; падение сайта посреди обработки (`crashDuringImages`) → возврат в pending, дообработка после запуска; восстановление зависшего импорта (stuck recovery); защита: Import failed — не обрабатывается; SIGTERM/IPC-shutdown доожидается.
- `images.test.ts` — `processImages` дубликаты (повтор — idempotent, `accepted=0`, `registered=0`).
- `setup.ts` — изоляция: временная БД импортёра (`os.tmpdir()`, `prisma migrate deploy`), env, гард fetch → 127.0.0.1, Redis-префикс `catalog-test-<pid>`.
- `helpers/` — FakeSite (HMAC по формуле importer; catalog/lookup/drafts/images/scrape-data + прокси картинок, реальный PNG), worker-child (bun + `"ipc"` stdio + IPC-shutdown), signed-request.

### Сторона сайта (`/api/internal/catalog/*`) — Часть B

- `internal-catalog.test.ts` — HMAC (±60 с границами, 64 КБ), drafts create (201 / 200 existed idempotent), race — один productId, images (dedupe по URL + sha256), lookup dedupe, scrape-data (originalPrice/lastScrapedAt).
- `importer-proxy.test.ts` — `/api/importer/*` (401/403/400/413/502/503).
- `visibility.test.ts` — видимость черновиков (catalog / product by id / categories / collections counter / cart 400 / orders + 409).
- `products-put.test.ts` — PUT /api/products/[id] — смягчённые правила черновика (name обязателен в published).
- `publish.test.ts` — POST /api/products/[id]/publish (401 без Origin+Host).
- Root: `vitest.config.ts` (site), `tests/setup.ts` (migrate deploy + env + guard), `tests/contract/internal-catalog.json` (контракты, общие для сайта и импортёра).

### Стабильность 8b

- `bun run test:integration` — зелёвые прогоны — 21/21 тестов (3 файла) + перезапуск после мутаций-отката.
- `bun run test:integration` — стабильность — **10 прогонов — 0 сбоев**.
- `bun run test:site` — зелёвые прогоны — 53/53 (5 файлов) + перезапуски после мутаций-отката.
- `bun run test:site` — стабильность — **10 прогонов — 0 сбоев**.

### Мутации (5)

- Мутация 1 — `mini-services/importer/src/lib/sources/index.ts` — ASIN `{10}` → `{9}` — падения: `POST /api/imports` — 400.
- Мутация 2 — `mini-services/importer/src/lib/sources/index.ts` — `https://www.amazon.com` → `https://www.amazon.net` — падения: 12 тестов (api.test — тело URL; времянки на рефрешах).
- Мутация 3 — `mini-services/importer/src/lib/images/converter.ts` — `MIN_SHORT_SIDE = 200` → `100_000` — падения: `images.test.ts` (too_small).
- Мутация 4 — `src/lib/product-filters.ts` — `isPublished` инвертирован — падения: `visibility.test.ts` (`expect(item).toBeDefined()`).
- Мутация 5 — `src/app/api/cart/route.ts` — корзина добавляет черновики (убрал `...PUBLISHED`) — падения: `visibility.test.ts` (`expected 200 to be 400`).
- Каждая мутация — временная (`git checkout -- <file>`), откат проверен (`git diff -- src` пуст).

### Критерии готовности 8b

- Интеграция: `bun run test:integration` — зелёвые — 21/21.
- Стабильность: 10 прогонов интеграции — 0 сбоев.
- Сайт: `bun run test:site` — зелёвые — 53/53.
- Мутации ×5 — падают — откат.
- `tsc --noEmit` (importer — чисто; root — предустановленные ошибки в `examples/websocket/*` и `scripts/gen-images.ts` — не мои, не в статусе изменений — проверены `git status`).
- `eslint` (importer — чисто; root — чисто).
- `next build` (importer — чисто; сайт — чисто; Turbopack-предупреждение в `generated/prisma` — предыдущее).
- Изоляция: временные БД (`os.tmpdir()`), Redis-префикс `catalog-test-<pid>`, временная директория хранилища; запрет 3000/3001 — проверено (см. «Изоляция»); рабочие БД (`prisma/dev.db`) не модифицированы; `git status` — без коммита.

### Изоляция

- Процессы до/после: изменения в процессах/портах отсутствуют — остались процессы, запущенные до начала (site dev: `bun.exe` `run dev` + `next dev -p 3000`); после прогонов — те же.
- Порты: 3000 (сайт) — проверено, что интеграционные тесты не пишут в него — фейковый сайт/бурмиратор — `127.0.0.1` (сетевой guard в `tests/integration/setup.ts` — запрет `fetch` к чужим хостам; FakeSite на `127.0.0.1`).
- Данные: рабочая БД `prisma/dev.db` — читалась? — нет — тесты пишут только во временные БД (`os.tmpdir()/kuklamarket-importer-test-<pid>-<ts>.db`). Сервер импортёра — не запущен (управляется рабочим деплоем, не тронут).

Остаточные замечания (фикстуры 8b):
- Ассерты `normalizeUrl` в `import-scenarios.test.ts` — используются только для построения ожидаемых ключей (`item.url` из `normalizeUrls` — canonical `https://www.amazon.com/dp/<ASIN>`); `normalizeUrl` с позиционными аргументами больше не вызывается в ассертах.

- Все unit-тесты из списка техзадания реализованы и проходят.
- `bun run test:importer` — 3 полных зелёвых прогона — 319/319 (17 файлов).
- Критерии стабильности: `http.test.ts` — 300 прогонов — 0 failures (до правки — 7 сбоев/300; фикс — `tests/helpers/mock-server.ts`).
- Python: `pytest services/youloveit-scraper/tests` — 26 passed.
- `tsc --noEmit`, `eslint`, `next build` (importer) — чисто.
