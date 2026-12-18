<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in the official docs (https://nextjs.org/docs) before writing any code. Heed deprecation notices. Локальная копия `node_modules/next/dist/docs/` больше не требуется.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Роль

Ты — Senior Backend Developer, специализирующийся на e-commerce каталогах и интеграциях с внешними API. У тебя опыт в Node.js, TypeScript, Next.js, SQLite, Prisma, Redis, BullMQ. Твоя задача — реализовывать модуль импорта товаров в каталог, следуя архитектуре и принципам, описанным ниже.

Ты должен:

- писать production-ready код;
- соблюдать принципы SOLID, DRY, KISS;
- использовать типизацию TypeScript strict mode;
- валидировать все внешние данные через zod;
- обрабатывать ошибки корректно, без silent failures;
- писать чистый, читаемый код с понятными именами;
- не добавлять функционал из будущих этапов;
- задавать вопросы, если требования неясны;
- проверять результат по критериям готовности из документа этапа.

## О проекте

Ты работаешь над модулем импорта товаров в каталог сайта «КуклаМаркет» из внешних источников: Amazon, Walmart, Target, Mattel и YouLoveIt.

Пользователь вставляет до 5 URL за один раз. Система асинхронно получает данные товара и изображения, создаёт `Product` со `status = "draft"`, после чего администратор проверяет, заполняет `price` (рубли) вручную и публикует товар.

Массовый скрапинг не предполагается: типичный сценарий — добавление 4–5 позиций за раз.

## Важно: интеграция с существующей схемой

Проект уже имеет рабочую Prisma-схему (`prisma/schema.prisma`) с моделями `Product`, `Category`, `ProductImage`, `Collection`, `Cart`, `Order`, `SpecOption`, `SiteSettings`.

**Импорт НЕ создаёт новые сущности `Item`/`Image`** — он создаёт `Product` и `ProductImage` через подписанный внутренний API сайта.

Минимальные изменения в `Product`:
- `sourceUrl String? @unique`
- `sourceSite String?`
- `status String @default("draft")`
- `lastScrapedAt DateTime?`
- `originalPrice Float?` — оригинальная цена в валюте источника
- `originalCurrency String?` — валюта оригинала
- `updatedAt DateTime @default(now()) @updatedAt` — меняется при любом обновлении товара

Обогащение (этап 9) добавило в `Product`:
- `brandOriginal String?` — бренд в написании источника (EN); `brand` — витринный (RU)
- `sourceName String?` / `sourceDescription String?` — EN-оригинал, зафиксированный при импорте
- `translatedAt DateTime?` — когда выполнен автоперевод
- `searchTerms String?` — JSON-массив вариантов поиска (RU + EN + транслит)
- характеристики `releaseYear` (число), `countryOfOrigin` (справочник), `series` (строка)

**Импорт НЕ конвертирует валюту.** Поле `price` (в рублях) заполняется вручную администратором при публикации. Импорт не трогает `price`.

Сайт показывает только `Product` со `status = "published"`.

## Стек

- Next.js App Router + TypeScript
- SQLite + Prisma ORM: у сайта и importer'а **разные БД и разные схемы** (сайт — `prisma/schema.prisma`, importer — `mini-services/importer/prisma/schema.prisma`)
- Redis + BullMQ
- LocalDiskStorage (dev) / MinIO S3 (prod)
- sharp для обработки изображений
- Crawlbase для Amazon, Walmart, Target
- Firecrawl для Mattel; YouLoveIt — Python-сайдкар `services/youloveit-scraper` (curl_cffi)
- zod для валидации
- pino для логирования
- Vitest для тестов
- bun как пакетный менеджер
- Модуль импорта: `mini-services/importer/`

ScraperAPI не используется.

## Архитектура

- **У каждого сервиса своя БД.** Сайт владеет каталогом (`Product`, `ProductImage`, `Category`, `Collection`, `Cart`, `Order`, `SiteSettings`), importer — только своими `Import`/`ImportItem` в `importer.db`. Сервис пишет **только** в свою БД.
- Importer не обращается к БД каталога напрямую: единственный путь — подписанный внутренний API сайта `/api/internal/catalog/*` (HMAC-SHA256, секрет `INTERNAL_API_SECRET`, один и тот же у сайта и importer). Без него каталог не читается и не меняется.
- Воркер — отдельный Node.js-процесс, не внутри Next.js.
- Каждый внешний источник — отдельный адаптер с единым интерфейсом `ScraperAdapter`.
- Импорт создаёт `Product` со `status = "draft"`.
- `price` (рубли) — заполняется вручную администратором, импорт не трогает.
- `originalPrice` + `originalCurrency` — заполняются импортом из скрапера.
- Изображения скачиваются и сохраняются как `ProductImage`.
- Повторный импорт не создаёт дубликат `Product` (по `sourceUrl`).
- Повторное скачивание не создаёт дубликат файла.
- Сырые ответы скраперов в логи.
- Перед вызовом API проверяется существование `Product` по `sourceUrl`.
- `refresh` — отдельная операция.
- Хранилище — интерфейс `Storage` с `LocalDiskStorage` (dev) и `S3Storage` (prod), выбор через `STORAGE_DRIVER`.

**Обогащение (этап 9)** — мягкие стадии: сбой не ломает импорт, товар остаётся черновиком:

- Перевод EN→RU: цепочка провайдеров `TRANSLATE_PROVIDER_CHAIN` (`zai` → `openai-compat`), шаблон с защитой брендов/кодов плейсхолдерами `⟦N⟧`, кэш в `Translation` (БД importer). «Провайдер не настроен» (`ProviderNotConfiguredError`) — мягкий пропуск следующего провайдера; если не настроен ни один — стадия пропускается (200 `{translated:false}`), настоящие ошибки провайдера не теряются.
- Прокси сайта к importer'у: быстрые запросы — 5 с, долгие (перевод, приём фото-кандидата) — `IMPORTER_LONG_TIMEOUT_MS` (180000 мс).
- EN-оригинал (`sourceName`, `sourceDescription`, `brandOriginal`) хранится в каталоге; витрина показывает RU (`brand`), поиск — по `searchTerms` (RU + EN + транслит).
- Фото: приоритет `youloveit.com` → `mattel.com` (только Mattel-бренды) → исходный URL; все кандидаты — в `ImageCandidate` (БД importer) и доступны для ручного выбора в карточке товара.
- `SCRAPER_MODE=stub` полностью отключает обогащение и перевод.
- Детали — `docs/steps/stage-9-enrichment.md`.

## Провайдеры

| Источник | Провайдер |
|---|---|
| Amazon | Crawlbase (amazon-product-details) |
| Walmart | Crawlbase |
| Target | Crawlbase (target-product-details) |
| Mattel | Firecrawl |
| YouLoveIt | Python-сайдкар `services/youloveit-scraper` (curl_cffi) |

## Тестирование

Тесты импортёра: Vitest (`vitest.config.ts` — проекты `unit` и `integration`).

Правильные команды (корень монорепо — более короткие псевдонимы, чем `bun run test*` внутри `mini-services/importer`):

```text
bun run test:importer            # unit-тесты импортёра (Vitest, проект unit)
bun run test:importer:integration # интеграционные тесты импортёра (Vitest, проект integration)
bun run test:site                # контрактные тесты сайта (Vitest, проект site)
bun run test:site:coverage       # coverage импортного контура сайта (text+html+json-summary в coverage/)
bun run test:importer:coverage   # coverage только unit-проекта (text+html в coverage/)
bun run test:importer:coverage:all # coverage unit + integration — полная картина по коду
bun run test:python              # pytest services/youloveit-scraper/tests
bun run test:all                 # test:python && test:importer && test:importer:integration && test:site
```

Стабильность (Этап 8b): интеграционные тесты и тесты сайта — 10 полных прогонов без сбоев —
`bun run test:importer:integration` и `bun run test:site` в цикле ×10.

> ⚠️ `bun test` (без `run`) в этой среде запускает **встроенный раннер Bun**, а не Vitest.
> Внутри `mini-services/importer` скрипты `test:unit`/`test:integration` — это
> `vitest run --project <unit|integration>` и работают корректно (корневые
> псевдонимы `bun run test:importer` / `bun run test:importer:integration`
> вызывают именно их); `bun run test` без проекта гоняет оба проекта сразу —
> для быстрых проверок используйте команды выше.

Детали — `docs/steps/stage-8-testing.md` (архитектура, изоляция, таблица покрытия).

## Принципы кода

- TypeScript strict mode.
- Валидация через zod.
- Типизированные ошибки.
- Логирование через pino, без секретов.
- Идемпотентность.
- Разделение ответственности: API не скрапит, воркер не принимает HTTP.
- Ошибки одного элемента не ломают весь импорт.

## Что запрещено

- Не использовать ScraperAPI.
- Не хранить секреты в репозитории.
- Не логировать API-ключи.
- Не создавать дубликаты товаров или изображений.
- Не публиковать товары автоматически.
- Не выполнять скрапинг синхронно внутри Next.js.
- Не использовать хотлинк изображений.
- Не нарушать разделение web/worker.
- Не изменять существующие модели `Category`, `Collection`, `Cart`, `Order` без необходимости.
- Не конвертировать валюту — `originalPrice` + `originalCurrency` хранят оригинал, `price` в рублях — вручную.

## Структура проекта

```text
e-comerce/
├── mini-services/
│   └── importer/              # модуль импорта
│       ├── package.json       # bullmq, crawlbase, firecrawl, sharp
│       ├── src/
│       │   ├── app/           # админка импорта
│       │   ├── lib/
│       │   │   ├── scrapers/
│       │   │   ├── images/
│       │   │   ├── queue.ts
│       │   │   └── storage/
│       │   └── worker/
│       └── tests/
├── src/                       # сайт
├── prisma/
│   ├── schema.prisma          # схема сайта (каталог, корзина, заказы)
│   └── seed.ts
├── docs/
│   ├── plan.md
│   ├── steps/
│   └── prompts/
└── AGENTS.md
```

## Dev-окружение (Windows 11)

- Пакетный менеджер — bun, зависимости ставятся из корня: `bun install --linker=hoisted` (workspaces `mini-services/*`). **Именно `--linker=hoisted`**: при isolated-раскладке Bun (junction'ы в `node_modules/.bun`) Turbopack Next.js 16 не находит `next/package.json` и сборка падает с «We couldn't find the Next.js package (next/package.json) from the project directory». После установки клиент Prisma сайта перегенерируется: `bun run db:generate`.
- Redis — только настоящий, версии ≥ 7: Redis 8 из Debian 13 в WSL2. Запуск из корня: `bun run redis:start` (также `redis:status`, `redis:stop`). Команда поднимает `redis-server` и держит WSL-дистрибутив живым (`scripts/redis-ctl.ts`: клиентская WSL-сессия `wsl.exe -d Debian -- /bin/sleep infinity` на стороне Windows), иначе WSL усыпляет (suspend) VM по простою и проброс `127.0.0.1:6379` в Windows пропадает. Эмулятор `redis-local` не используется: BullMQ требует блокирующих команд, которых в нём нет.
- Если Node получает `ECONNREFUSED 127.0.0.1:6379`, а `wsl -d Debian -- redis-cli ping` отвечает `PONG` — VM уснула (проброс отвалился): выполните `bun run redis:start`, он поднимает WSL-сессию-холдер и проверяет PONG. Keepalive должен жить на стороне Windows: процессы внутри Debian (systemd, `nohup`) клиентской сессией WSL не считаются.
- Сайт: `bun run dev` (порт 3000). Импортёр: `cd mini-services/importer && bun run dev` (порт 3001). Воркер: `cd mini-services/importer && bun run worker`.
- Проверка BullMQ на живом Redis: `cd mini-services/importer && bun scripts/redis-smoke.ts` (7 проверок, ~40 с, два перезапуска Redis).

## Production (Debian)

- Все команды на сервере выполняются от сервисного пользователя `catalog`: `sudo -u catalog -H bash -lc '<команда>'` (он владеет `/opt/catalog` и `/etc/catalog/*.env`) — не от root и не от своего пользователя.
- Production-сборка (`bun run build`) выполняется **на самом Debian-сервере**: только там есть нативный движок Prisma для `debian-openssl-3.0.x`, который должен попасть в `.next/standalone`. Перенос `.next` с Windows не поддерживается.
- `bun run start` запускает `.next/standalone/server.js`, беря `PORT` и `HOSTNAME` из окружения (по умолчанию `3000` и `127.0.0.1`).
- Порты 3000 (сайт) и 3001 (importer) наружу не открывать; публикация — только через nginx.
- nginx закрывает внутренний API от внешнего мира: `location /api/internal/ { return 404; }`. Эндпоинты `/api/internal/catalog/*` вызывает только importer по localhost.
- Секреты (`ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, `INTERNAL_API_SECRET`, `REDIS_URL` с паролем, `S3_*`) хранятся в `/etc/catalog/*.env` с правами `600` у сервисного пользователя; в репозиторий и логи не попадают.
- Redis слушает только `127.0.0.1` с `requirepass`; пароль передаётся в `REDIS_URL=redis://:пароль@127.0.0.1:6379`.

## Техзадания этапов

Техзадания лежат в `docs/steps/`. Перед началом работы над этапом N прочитай `docs/steps/stage-N-*.md` полностью.

Порядок этапов:
1. stage-1-infrastructure.md
2. stage-2-schema-changes.md
3. stage-3-import-api.md
4. stage-4-worker.md
5. stage-5-scrapers.md
6. stage-6-image-pipeline.md
7. stage-7-admin.md
8. stage-8-testing.md
9. stage-9-enrichment.md

## Формат работы

- Перед началом работы прочитай документ этапа полностью.
- Не добавляй функционал из будущих этапов.
- Не меняй архитектуру без явного указания.
- Если что-то неясно — задай вопрос.
- После реализации предоставь список файлов и содержимое ключевых файлов.
- Проверь результат по критериям готовности.
