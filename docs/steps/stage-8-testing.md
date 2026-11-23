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

### Интеграция (`tests/integration/`)

1. Полный цикл через BullMQ на `TEST_REDIS_URL`:
   `POST /api/imports` → очередь `scrape` (статус импорта меняется `pending → processing → completed/failed`).
2. С маркером `fail-invalid` — элемент failed, остальные не страдают.
3. Композитная проверка `processImport`: created/skipped/updated/failed по итогам.
4. Повторный импорт — элементы `skipped`, `Product.sourceUrl` дедуп срабатывает со стороны сайта (2 фикстурные не создают дубли).

### Сторона сайта (`/api/internal/catalog/*`)

1. `draft` + `originalPrice/originalCurrency` заполняются из скрапера; `price` — нет (вручную, рубли).
2. Refresh (kind=refresh) обновляет `originalPrice/originalCurrency/lastScrapedAt`, не меняет `price`.
3. Повторный draft — не создаёт дубль (`skipped`, `existed=true`).

### Критерии готовности 8a

- Все unit-тесты из списка техзадания реализованы и проходят.
- `bun run test:importer` — 3 полных зелёвых прогона — 319/319 (17 файлов).
- Критерии стабильности: `http.test.ts` — 300 прогонов — 0 failures (до правки — 7 сбоев/300; фикс — `tests/helpers/mock-server.ts`).
- Python: `pytest services/youloveit-scraper/tests` — 26 passed.
- `tsc --noEmit`, `eslint`, `next build` (importer) — чисто.
