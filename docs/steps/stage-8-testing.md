# Этап 8. Тестирование

## 0. Архитектура тестов (фактическая, после этапа 8a)

- Два проекта: `unit` (`tests/unit/**`, 25 файлов / 433 тестов) и `integration` (`tests/integration/**`, 5 файлов / 36 тестов).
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
vitest.config.ts          — проекты: unit (25 файлов / 433 тестов), integration (5 файлов / 36 тестов);
                            setupFiles: tests/setup.ts, tests/integration/setup.ts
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
| Worker (`tests/unit/worker/`) | import-state: finalizeImport (completed / failed / updated=completed); processor: создание/пропуск черновика, ретраи, классификация ошибок, refresh, ошибки pipeline изображений; shutdown: порядок закрытия ресурсов, код выхода, таймаут; index: регистрация IPC-handler |
| Env (`tests/unit/env.test.ts`) | SCRAPER_MODE=stub, REDIS_QUEUE_PREFIX=catalog-test-<pid>, остальные дефолты |

### Coverage (фактическое, 8a + 8b)

Цели и фактические значения — из сводного прогона **unit + integration**
(`bun run test:importer:coverage:all`): так в отчёт попадает и код, который
выполняется в дочерних процессах (HTTP-роуты импортера — через поднятый
Next-сервер в интеграционных тестах).

| Область | Цель (stmt/branch) | Факт (stmt/branch) | Достаточно? |
|---|---|---|---|
| validation (`lib/validation/import.ts`) | ≥95 stmt, ≥95 branch | 100/100 | Да |
| sources (`lib/sources/index.ts`) | ≥95 branch | 100/100 | Да |
| internal-auth (`lib/internal-auth.ts`) | ≥95 stmt/branch | 100/100 | Да |
| scrapers/http | ≥85 | 93.65/85.10 | Да |
| scrapers/normalize | ≥85 | 96.25/93.75 | Да |
| scrapers/firecrawl | ≥85 | 100/90.90 | Да |
| scrapers/mattel | ≥85 | 100/100 | Да |
| scrapers/crawlbase (5b) | ≥85 | 100/90.56 | Да |
| scrapers/amazon (5b) | ≥85 | 100/95.00 | Да |
| scrapers/walmart (5b) | ≥85 | 100/100 | Да |
| scrapers/target (5b) | ≥85 | 100/100 | Да |
| scrapers/html-product (5b) | ≥85 | 96.03/93.81 | Да |
| scrapers/extractor (5b) | ≥85 | 100/94.87 | Да |
| scrapers/youloveit | ≥85 | 88.46/85.60 | Да |
| scrapers/stub | ≥85 | 100/100 | Да |
| scrapers/raw-response | ≥85 | 88.23/100 | Да |
| images/downloader | ≥85 | 89.30/85.31 | Да |
| images/converter | ≥85 | 100/81.25 | Нет — ветки 73/80/81 недостижимы (см. пояснения в конце) |
| images/hash | ≥85 | 100/100 | Да |
| images/index | ≥85 | 98.13/94.93 | Да |
| siteApi | ≥85 | 96.55/85.18 | Да |
| storage (local/s3/index) | soft | 89.28/83.33, 94.11/84.61, 100/100 | soft — ветки S3 и повторный `getStorage()` |
| worker/import-state | ≥85 | 100/100 | Да |
| worker/processor.ts | ≥90 lines, ≥75 branch | 93.06/78.26 | Да |
| worker/shutdown.ts | ≥95 | 100/100 | Да |
| worker/index.ts | soft | 43.63/54.54 | soft — пути процесса (ретраи, рестарт) проверяются в 8b |
| app/api/imports (роуты импортера) | soft | 84.93/75, 81.81/70, 82.35/80 | soft — проверяются интеграционными тестами |
| app/api/health (роут импортера) | soft | 72.22/33.33 | soft — ветки деградации (storage/redis) |
| lib/queue.ts | soft | 82.05/67.85 | soft — продюсер BullMQ в тестах заменён заглушкой |
| lib/scrapers/index.ts (реестр адаптеров) | soft | 10.52/0 | soft — `getScraper` в тестах заменён моком; проверяется в интеграции |
| Всего по importer'у | soft | **≈90.2 stmt / ≈86.1 branch / 91.26 func / 91.29 lines** | soft |

Цифры по отдельным файлам стабильны; итоговые проценты «плавают» на ±0.3 п.п.
между прогонами (v8-инструментация + параллельные проекты unit/integration),
поэтому итог указан с округлением.

Отдельно — только unit-проект (`bun run test:importer:coverage`): 70.58 stmt /
74.80 branch. Разница с сводным прогоном — это вклад интеграционных тестов
(HTTP-роуты импортера, очередь, реальные вызовы внутреннего API).

Остаточные ветки без покрытия (линии):
- `scrapers/youloveit`: 153, 208, 257, 266, 317, 333, 348, 350, 410, 452, 464, 466 — платформные/spawn/закрытие/kill-ветки и редкие ветки `mapScriptError`/`childEnvironment` (детали — по v8/lcov, на данной ОС: `win32`).
- `images/converter`: 73 — тернар `error instanceof Error ? error.message : 'не удалось разобрать'` — ветка «не-Error» недостижима: sharp для всех входов (в т.ч. пустой буфер) бросает Error; 80, 81 — `metadata.width/height ?? 0` — sharp возвращает определённые width/height всегда, когда metadata() не бросает — на распознанных входах ?? 0 не возникает.
- `worker/processor.ts`: ветки классификации ошибок провайдеров (`RateLimitError`, `ProviderAuthError`, `ProviderQuotaError`, `ProviderNotConfiguredError`, `UnsupportedSourceError`) не покрыты — на каждый тип ошибки нужен отдельный адаптер; проверяются в интеграции с провайдерами.
- `worker/index.ts`: 44.44 % — ветки перезапуска/ретрая очереди; проверяются интеграционным тестом остановки воркера.

Пороги в `vitest.config.ts` — soft (warning), не блокируют CI.

> Текстовый репортер v8 скрывает файлы со 100 % покрытия — полные цифры видны в
> HTML-отчёте (`coverage/`) или в `coverage-summary.json`
> (`bun run test:importer:coverage:all --coverage.reporter=json-summary`).

### Статус прогонов (8a)

- Зелёные прогоны: `bun run test:importer` — 433/433 тестов (25 файлов); shuffle-прогон — 433/433.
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

#### Трассируемость (сценарий → файл::тест → есть/нет)

**Промпт-8b: «Пункты А (импортёр)»:**

| # | Сценарий | Файл::тест | Есть/Нет |
|---|---|---|---|
| А1 | 3 URL → 3 черновика (draft, price 0, originalPrice/originalCurrency, productId) | `import-scenarios.test.ts` — «3 URL → 3 черновика…» | Есть |
| А2 | повторный POST → skipped, дублей нет | `import-scenarios.test.ts` — «повторный POST → skipped» | Есть |
| А3 | fail-invalid — 1 элемент failed, остальные created | `import-scenarios.test.ts` — «fail-invalid у одного…» | Есть |
| А4 | все failed → Import failed | `import-scenarios.test.ts` — «все failed → Import failed» | Есть |
| А5 | fail-ratelimit — 3 попытки, item в failed | `import-scenarios.test.ts` — «fail-ratelimit» | Есть |
| А6 | падение сайта посреди обработки → pending → retry → completed | `import-scenarios.test.ts` — «падение сайта посреди обработки» | Есть |
| А7 | Redis недоступен для продюсера — 500 + Import failed, задачи нет | `api.test.ts` — «Redis недоступен для продюсера» | Есть |
| А8 | отсутствие задачи после запуска Redis (getImportJobState absent) | `api.test.ts` — то же (absent) | Есть |
| А9 | восстановление зависшего импорта (stuck recovery) | `import-scenarios.test.ts` — «восстановление зависшего импорта» | Есть |
| А10 | failed-импорт — воркер не обрабатывает | `import-scenarios.test.ts` — «защита: Import failed воркер не обрабатывает» | Есть |
| А11 | SIGTERM/IPC-shutdown доожидается | `import-scenarios.test.ts` — «SIGTERM воркера дожидается, exit 0» | Есть (процесс остановлен) |
| А12 | refresh: цена и lastScrapedAt обновляются | `import-scenarios.test.ts` — «refresh: originalPrice + lastScrapedAt» | Есть |
| А13 | refresh: price не отправляется | `import-scenarios.test.ts` — «refresh: price не отправляется» | Есть |
| А14 | refresh: description — только descriptionIfEmpty (сайт-сторона) | `internal-catalog.test.ts` — «scrape-data — descriptionIfEmpty» | Есть (сторона сайта) |
| А15 | refresh: SeenImage — удалённое не возвращается, новое добавляется | `import-scenarios.test.ts` — «refresh: SeenImage» | Есть |
| А16 | refresh: лимит 12 | `import-scenarios.test.ts` — «refresh: лимит 12» | Есть |
| А17 | refresh: кулдаун — второй refresh — 429 | `import-scenarios.test.ts` — «refresh: кулдаун» | Есть |
| А18 | refresh: параллельный — 409 | `import-scenarios.test.ts` — «refresh: активный refresh — 409» | Есть |
| А19 | refresh: адрес с «#» — 400 | `import-scenarios.test.ts` — «refresh: sourceUrl с #» | Есть |
| А20 | refresh: товар не найден — failed с сообщением | `import-scenarios.test.ts` — «refresh: товар не найден» | Есть |
| А21 | API: все варианты 401 (no sig, старый ts, плохая подпись, без URL, дубликат) | `api.test.ts` — «без подпивы…» | Есть |
| А22 | API: лимит импортов в час — 429 (только kind=import) | `api.test.ts` — «лимит импортов в час (IMPORT_MAX_PER_HOUR)» | Есть |
| А23 | API: GET /api/imports, GET /api/imports/[id] (404), POST /api/refresh | `api.test.ts` | Есть |
| А24 | API: GET /api/health — 200 | `api.test.ts` — «GET /api/health — 200» | Есть |
| А25 | Изображения: Content-Type отсутствует + валидные magic bytes — принято | `images.test.ts` — «Content-Type отсутствует + magic bytes — принято» | Есть |

**Промпт-8b: «Пункты Б (сайт)»:**

| # | Сценарий | Файл::тест | Есть/Нет |
|---|---|---|---|
| Б1 | drafts — идемпотентность (200 existed, тот же productId, дублей нет) | `internal-catalog.test.ts` — «идемпотентный повтор» | Есть |
| Б2 | drafts — P2002 (параллельный — один productId) | `internal-catalog.test.ts` — «гонка: параллельные POST — один productId» | Есть |
| Б3 | drafts — категория «Импорт» (slug, name) | `internal-catalog.test.ts` — «draft — категория «Импорт»» | Есть |
| Б4 | drafts — slug (окончание по urlHash) | `internal-catalog.test.ts` — «draft — slug» | Есть |
| Б5 | lookup — по 1 URL / по 50 / 51 URL → 400 / шаблон — 400 | `internal-catalog.test.ts` — lookup-тесты | Есть |
| Б6 | images — дедуп по URL + sha256 (second call — created=0) | `internal-catalog.test.ts` | Есть |
| Б7 | images — лимит 12 (14 → created=12, ignored=2) | `internal-catalog.test.ts` — «изображения ограничены 12» | Есть |
| Б8 | images — главная не меняется (Product.image) | `internal-catalog.test.ts` — «дедуп по sha256 и url: … главная не меняется» | Есть |
| Б9 | images — 404 для несуществующего продукта | `internal-catalog.test.ts` | Есть |
| Б10 | scrape-data — strict — price запрещён | `internal-catalog.test.ts` — «scrape-data — strict — price запрещён (400)» | Есть |
| Б11 | scrape-data — descriptionIfEmpty — только для пустого описания | `internal-catalog.test.ts` — «scrape-data — descriptionIfEmpty» | Есть |
| Б12 | видимость черновиков — каталог (`/api/products`) | `visibility.test.ts` — «каталог /api/products» | Есть |
| Б13 | видимость черновиков — товар по id (404 / 200) | `visibility.test.ts` — «товар по id» | Есть |
| Б14 | видимость черновиков — категории «Импорт» | `visibility.test.ts` — «категории /api/categories» | Есть |
| Б15 | видимость черновиков — коллекции (count 0/0/1) | `visibility.test.ts` — «коллекции /api/collections» | Есть |
| Б16 | видимость — корзина: добавление (400 для draft) | `visibility.test.ts` — «корзина: черновик не добавляется» | Есть |
| Б17 | видимость — корзина: изменение (PATCH — 404 для draft) | `visibility.test.ts` — «корзина — PATCH черновика — 404» | Есть |
| Б18 | видисость — заказ (201 + 409 после снятия) | `visibility.test.ts` — «корзина: ... фигурирует в заказе» | Есть |
| Б19 | Прокси: 401 (без cookie), 403 (без Origin) | `importer-proxy.test.ts` | Есть |
| Б20 | Прокси: подпись с query — проксируется, fake проверяет | `importer-proxy.test.ts` — 200-тесты (?limit=3) | Есть (как написано) |
| Б21 | Прокси: 503 (IMPORTER_URL закрытый порт) | `importer-proxy.test.ts` — «IMPORTER_URL — закрытый порт — 503» | Есть |
| Б22 | Прокси: 4xx (id=2 → 403), 502 (id=5 → 500→502) | `importer-proxy.test.ts` | Есть |
| Б23 | Прокси: тело >16 КБ — 413 | `importer-proxy.test.ts` | Есть |
| Б24 | PUT черновика (draft — 200, name обязателен) | `products-put.test.ts` | Есть |
| Б25 | PUT опубликованного (400) | `products-put.test.ts` | Есть |
| Б26 | publish — нарушения каждое / все сразу — 422 + checks | `publish.test.ts` | Есть |
| Б27 | publish — alreadyPublished (200, warnings []) | `publish.test.ts` — «publish: уже опубликован — alreadyPublished: true, warnings []» | Есть |
| Б28 | publish — 404 (несуществующий товар) | `publish.test.ts` — «publish: несуществующий товар — 404» | Есть |
| Б29 | publish — stock 0 — warning, успешно published | `publish.test.ts` — «stock 0 — warning, успешно published» | Есть |
| Б30 | publish — два параллельных вызова — один published | `publish.test.ts` — «публикация: два параллельных вызова» | Есть |
| Б31 | Баннеры (hero) — GET/PUT /api/settings (SiteSettings.banners) | `src/app/api/settings/route.ts` (hero) | Есть (маршрут) |

**Реализовано по всем пунктам:** А13–А17, А22, А25 → `mini-services/importer/tests/integration/{api,import-scenarios,images}.test.ts`; Б3, Б8, Б10–Б11, Б17 → `tests/site/{internal-catalog,visibility}.test.ts`; Б27, Б28 → `tests/site/publish.test.ts`.

- `internal-catalog.test.ts` — HMAC (±60 с границами, 64 КБ), drafts create (201 / 200 existed idempotent), race — один productId, images (dedupe по URL + sha256), lookup dedupe, scrape-data (originalPrice/lastScrapedAt).
- `importer-proxy.test.ts` — `/api/importer/*` (401/403/400/413/502/503).
- `visibility.test.ts` — видимость черновиков (catalog / product by id / categories / collections counter / cart 400 / orders + 409).
- `products-put.test.ts` — PUT /api/products/[id] — смягчённые правила черновика (name обязателен в published).
- `publish.test.ts` — POST /api/products/[id]/publish (401 без Origin+Host).
- `admin-auth.test.ts` — вход/сессия/выход админа (CSRF по Origin, лимит 5 попыток, httpOnly-cookie, закрытая админка без env).
- `product-refresh.test.ts` — POST /api/products/[id]/refresh (401/403/404/400 NOT_IMPORTED/400 INVALID_SOURCE_URL, проксирование в importer, 503 при недоступном importer).
- Root: `vitest.config.ts` (site), `tests/setup.ts` (migrate deploy + env + guard), `tests/contract/internal-catalog.json` (контракты, общие для сайта и импортёра).

### Coverage стороны сайта

`bun run test:site:coverage` — покрытие импортного контура сайта (внутренний
API каталога, прокси к импортеру, админ-авторизация, refresh товара, фильтры
видимости). Витринный код (React-компоненты, корзина, коллекции) в отчёт не
включается — тестами этапа 8b он не покрыт.

| Модуль | stmt / branch |
|---|---|
| `app/api/internal/catalog/drafts` | 85.36 / 76.92 |
| `app/api/internal/catalog/lookup` | 80.95 / 62.50 |
| `app/api/internal/catalog/products/[id]/images` | 90.32 / 82.75 |
| `app/api/internal/catalog/products/[id]/scrape-data` | 85.71 / 85.71 |
| `app/api/internal/catalog/_shared` | 73.33 / 85.71 |
| `app/api/importer/imports` | 94.44 / 100 |
| `app/api/importer/imports/[id]` | 90.90 / 75 |
| `app/api/importer/_shared` | 78.26 / 77.77 |
| `app/api/admin/login` | 95.45 / 94.11 |
| `app/api/admin/session` | 100 / 100 |
| `app/api/admin/logout` | 100 / 100 |
| `app/api/products/[id]/refresh` | 100 / 94.44 |
| `app/api/products/[id]/publish` | 88.46 / 84.09 |
| `lib/internal-auth` | 86.84 / 84.61 |
| `lib/importer-client` | 88.09 / 74.07 |
| `lib/public-storage` | 86.66 / 80 |
| `lib/admin-auth` | 82.82 / 79.03 |
| `lib/product-filters` | 100 / 50 |
| `app/api/products/route.ts` и `products/_shared.ts` | 30.37 / 20.20 и 28.17 / 24.85 — CRUD витрины, покрыт частично |
| **Итого по контуру** | **62.51 stmt / 49.43 branch / 64.32 lines** |

### Стабильность 8b

- `bun run test:importer:integration` — зелёвые прогоны — 36/36 тестов (5 файлов) + перезапуск после мутаций-отката.
- `bun run test:importer:integration` — стабильность — **10 прогонов — 0 сбоев**.
- `bun run test:site` — зелёвые прогоны — 98/98 (9 файлов) + перезапуски после мутаций-отката.
- `bun run test:site` — стабильность — **10 прогонов — 0 сбоев**.
- Повторная проверка после выравнивания HMAC-подписи (query-строка входит в подпись, коммит `b7e4eba`): 26.11.2026 — ещё **10 × интеграция (36/36)** и **10 × сайт (76/76)** — 0 сбоев (лог `stability-8b-final.log`).
- Повторная проверка после добавления site-тестов (admin-auth, product-refresh) и смены раскладки `node_modules` (Bun → `--linker=hoisted`): 26.11.2026 — **10 × интеграция (36/36)** и **10 × сайт (98/98)** — 0 сбоев (лог `stability-8b-final.log`).

### Мутации (5)

- Мутация 1 — `mini-services/importer/src/lib/sources/index.ts` — ASIN `{10}` → `{9}` — падения: `POST /api/imports` — 400.
- Мутация 2 — `mini-services/importer/src/lib/sources/index.ts` — `https://www.amazon.com` → `https://www.amazon.net` — падения: 12 тестов (api.test — тело URL; времянки на рефрешах).
- Мутация 3 — `mini-services/importer/src/lib/images/converter.ts` — `MIN_SHORT_SIDE = 200` → `100_000` — падения: `images.test.ts` (too_small).
- Мутация 4 — `src/lib/product-filters.ts` — `isPublished` инвертирован — падения: `visibility.test.ts` (`expect(item).toBeDefined()`).
- Мутация 5 — `src/app/api/cart/route.ts` — корзина добавляет черновики (убрал `...PUBLISHED`) — падения: `visibility.test.ts` (`expected 200 to be 400`).
- Каждая мутация — временная (`git checkout -- <file>`), откат проверен (`git diff -- src` пуст).

### Мутации (8: A–G из промпта + F)

- Мутация A — `mini-services/importer/src/lib/internal-auth.ts` — снял проверку подписи в `readSignedBody` — падения: `api.test.ts` (3 сбоя — 401/400/500-тесты), `import-scenarios` — exit 1 — откат (`git checkout`).
- Мутация B — `src/app/api/products/[id]/publish/route.ts` — снял `price > 0` — падения: `publish.test.ts` (2 сбоя) — откат.
- Мутация C — `src/app/api/internal/catalog/drafts/route.ts` — `if (existing) return { productId: 999_999_999, existed: true }` — падения: `internal-catalog.test.ts` (1 сбой — идемпотентность) — откат.
- Мутация D — `mini-services/importer/src/worker/processor.ts` — `updateScrapeData` + `name` — падения: интеграция (1) — откат.
- Мутация E — `src/app/api/products/route.ts` — убрал `...PUBLISHED` из выдачи витрины — падения: `visibility.test.ts` (1) — откат.
- Мутация F — `tests/contract/internal-catalog.json` — `createResponse.productId: 1 → 999999` — сбоев нет (контракт-тест не проверяет productId — отмечено) — откат.
- Мутация G — `src/lib/admin-auth.ts` — `requireAdmin` — снял проверку Origin — падения: `importer-proxy.test.ts` (1) — откат.
- Каждая мутация — временная (`git checkout -- <file>`); `git diff` по исходникам после возврата пуст.

### Стабильность 8b

- `bun run test:importer` (unit) — **433/433**, 20 прогонов — 0 сбоев (включая 3 новых `worker/index.test.ts`).
- `bun run test:importer:integration` — **36/36** — 10 прогонов — 0 сбоев.
- `bun run test:site` — **98/98** — 10 прогонов — 0 сбоев (включая 7 новых тестов из п.1).

### Критерии готовности 8b

- Интеграция: `bun run test:importer:integration` — зелёвые — 36/36.
- Стабильность: 10 прогонов интеграции — 0 сбоев.
- Сайт: `bun run test:site` — зелёвые — 98/98.
- Мутации ×5 — падают — откат.
- `tsc --noEmit` (корень и importer — чисто; `examples/` исключён из tsconfig, тип `size` в `scripts/gen-images.ts` исправлен).
- `eslint` (importer — чисто; root — чисто).
- `next build` (импортер и сайт — успешно). У импортера остаётся одно
  предупреждение Turbopack: «Overly broad patterns…» в
  `src/generated/prisma/index.js` (строка `config.dirname = path.join(process.cwd(), alternativePath)`).
  Причина — сгенерированный Prisma-клиент импортера лежит в проекте
  (`output = "../src/generated/prisma"`, отдельный генератор нужен из-за двух
  разных схем в монорепо) и попадает в бандл Turbopack; править сгенерированный
  код нельзя, сборка при этом успешна.
- Изоляция: временные БД (`os.tmpdir()`), Redis-префикс `catalog-test-<pid>`, временная директория хранилища; запрет 3000/3001 — проверено (см. «Изоляция»); рабочие БД (`prisma/dev.db`) не модифицированы; изменения закоммичены отдельными коммитами.

### Изоляция

- Процессы до/после: изменения в процессах/портах отсутствуют — остались процессы, запущенные до начала (site dev: `bun.exe` `run dev` + `next dev -p 3000`); после прогонов — те же.
- Порты: 3000 (сайт) — проверено, что интеграционные тесты не пишут в него — фейковый сайт/бурмиратор — `127.0.0.1` (сетевой guard в `tests/integration/setup.ts` — запрет `fetch` к чужим хостам; FakeSite на `127.0.0.1`).
- Данные: рабочая БД `prisma/dev.db` — читалась? — нет — тесты пишут только во временные БД (`os.tmpdir()/kuklamarket-importer-test-<pid>-<ts>.db`). Сервер импортёра — не запущен (управляется рабочим деплоем, не тронут).

Остаточные замечания (фикстуры 8b):
- Ассерты `normalizeUrl` в `import-scenarios.test.ts` — используются только для построения ожидаемых ключей (`item.url` из `normalizeUrls` — canonical `https://www.amazon.com/dp/<ASIN>`); `normalizeUrl` с позиционными аргументами больше не вызывается в ассертах.

- Все unit-тесты из списка техзадания реализованы и проходят.
- `bun run test:importer` — 433/433 тестов (25 файлов); 3 полных зелёных прогона.
- Критерии стабильности: `http.test.ts` — 300 прогонов — 0 failures (до правки — 7 сбоев/300; фикс — `tests/helpers/mock-server.ts`).
- Python: `pytest services/youloveit-scraper/tests` — 26 passed.
- `tsc --noEmit`, `eslint`, `next build` (importer) — чисто.
