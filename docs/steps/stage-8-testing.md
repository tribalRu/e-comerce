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
                            временная БД в os.tmpdir(); `prisma db push`; Redis-префикс catalog-test-<pid>;
                            запрет исходящих походов кроме 127.0.0.1 (fetch + mock-серверы); дефолты env
tests/integration/setup.ts — Redis-префикс catalog-test-<pid>
tests/helpers/            — mock-сервер (HTTP на 127.0.0.1 + HMAC-проверка), image-gen (sharp),
                            signed (HMAC-подписанный запрос), fixtures (фикстуры mattel, markery stub),
                            items, stub-markers
```

### Unit-тесты (по областям)

| Область | Файлы |
|---|---|
| Валидация (`tests/unit/validation/import.test.ts`) | 1–5 URL, trim, http/https, 2048, пустой массив, не-URL, дубликаты после нормализации |
| Источники (`tests/unit/sources.test.ts`) | detectSource (5 доменов + поддомены + evilamazon/amzn.to/a.co/unknown), normalizeUrl (Amazon ASIN, tracking params, регистр) |
| Внутренний auth (`tests/unit/internal-auth.test.ts`) | подпись, ±60 с границами, тело 64 КБ, 401/413/503 (короткий секрет) |
| siteApi (`tests/unit/siteApi.test.ts`) | подпись (сервер верифицирует), ретраи 5xx, 4xx без повторов, NETWORK_ERROR |
| Скраперы — `tests/unit/scrapers/` | http (классификация, таймаут, 5 МБ), normalize, firecrawl, mattel (реальные фикстуры 1–2 МБ), raw-response, stub (маркеры fail-invalid/fail-ratelimit/fail-5xx/no-price), youloveit (фейковый интерпретатор) |
| Изображения — `tests/unit/images/` | downloader (Content-Type, magic bytes, SSRF, редиректы, UA/Referer), converter (webp, gif-first-frame, too_small, invalid), index/processImages (порядок, dedupe, SeenImage refreshOnly) |
| Storage (`tests/unit/storage/index.test.ts`) | LocalDiskStorage (писать, ping, path traversal), S3Storage (HeadBucket ping, public URL) |
| Worker (`tests/unit/worker/import-state.test.ts`) | finalizeImport: completed / failed / updated=completed |
| Env (`tests/unit/env.test.ts`) | SCRAPER_MODE=stub, REDIS_QUEUE_PREFIX=catalog-test-<pid>, остальные дефолты |

### Coverage (фактическое, 8a)

```
All files:  Statements 60% | Branches 60.7% | Functions 59.8% | Lines 60.4%
```
Пороги в `vitest.config.ts` — 40% (soft).

### Статус прогонов (8a)

- Описанно в `docs/steps/stage-8a-status.md`: 6 последовательных прогонов — 185/185 тестов, 17 файлов, все зелёные.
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
- `bunx vitest run --project unit` — 3 подряд — стабильные (185/185).
- `tsc --noEmit`, `eslint`, `next build` — чисто.
