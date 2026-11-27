# Этап 9. Обогащение импорта: русский текст, фото, характеристики

## 0. Цель и границы

Этап 9 обогащает импорт: переводит название/описание/характеристики на русский,
приоритизирует фотографии с `youloveit.com` (фолбек `mattel.com`), добавляет новые
поля характеристик и расширенный поиск.

Границы (нарушать нельзя):

- импорт не трогает `price` (рубли) и `status` — цена и публикация только вручную;
- importer не пишет в БД каталога напрямую — только подписанный HMAC API сайта;
- ошибка любой стадии обогащения не ломает импорт: товар остаётся черновиком с
  исходными (EN) данными;
- `SCRAPER_MODE=stub` полностью отключает обогащение и перевод (dev/тесты без сети).

## 1. Где что хранится

| Данные | Где | Почему |
|---|---|---|
| RU-тексты, характеристики, `brandOriginal`, `sourceName/sourceDescription`, `translatedAt`, `searchTerms` | БД сайта (`Product`) | Витрина, поиск и админка работают с каталогом |
| Товарные фото | Хранилище сайта (LocalDisk/S3) | Фото товара — часть галереи `ProductImage` |
| Кэш переводов | БД importer (`Translation`) | Повторный перевод не тратит токены |
| Кандидаты фото | БД importer (`ImageCandidate`) | Ждут ручного выбора админа |
| Превью кандидатов | Хранилище importer | Служебные файлы, витрина их не читает |
| Реестр брендов | Код importer (`src/lib/brands.ts`) | Одна правда для защиты имён и фолбэка Mattel |
| Справочник RU-значений | `SpecOption` в БД сайта | Импорт читает `GET /api/internal/catalog/spec-options` |

## 2. Поля каталога (сайт)

Миграция `prisma/migrations/20261126180213_add_enrichment_fields`:

| Поле | Тип | Смысл |
|---|---|---|
| `Product.brandOriginal` | `String?` | Бренд в написании источника («Barbie»). `Product.brand` — витринный (RU) |
| `Product.sourceName` | `String?` | Название источника (EN), зафиксировано при импорте |
| `Product.sourceDescription` | `String?` | Описание источника (EN) |
| `Product.translatedAt` | `DateTime?` | Когда выполнен автоперевод (`null` — не переводился) |
| `Product.searchTerms` | `String?` (JSON) | Массив вариантов поиска: RU + EN + транслит |

Новые характеристики (`Product.specs`):

| Поле | Тип | Смысл |
|---|---|---|
| `releaseYear` | число 1900–2100 | Год выпуска |
| `countryOfOrigin` | строка (справочник) | Страна производства |
| `series` | строка (до 80) | Серия (например, «Dream Ella») |

`countryOfOrigin` добавлен в `SPEC_OPTION_FIELD_KEYS` (`src/lib/spec-options.ts`) и в
справочник `SpecOption`; досев новых полей — `src/lib/spec-options-server.ts`.

## 3. Поиск

`src/lib/translit.ts`:

- `transliterateRuToEn` — транслит RU→EN («Барби» → «Barbi»);
- `buildSearchTerms` — собирает варианты: RU-название, EN-оригинал, бренд RU/EN,
  транслит, персонаж/линейка;
- `slugifyName` — slug имени.

`searchTerms` пересобирается при создании черновика, при `scrape-data` и при
ручном переводе. `GET /api/products` ищет по `name`, `brand`, `brandOriginal` и
`searchTerms` — поэтому «Барби», «Barbie» и «Barbi» находят один товар.

## 4. Перевод

### 4.1. Пайплайн

```text
воркер (scrape) → translateProduct()
  1. spec-map: EN-характеристики → RU по справочнику и алиасам (без LLM)
  2. остаток (непокрытые значения) + имя/описание → LLM (temperature 0, JSON)
  3. пост-валидация: плейсхолдеры 1:1, кириллица, лимиты, значения из словаря
  4. кэш Translation (hash входа + версия шаблона)
  → PATCH /api/internal/catalog/products/[id]/scrape-data
```

Шаблон перевода (`src/lib/translate/template.ts`):

- `protectText` — бренд, персонаж, линейка, лицензия → плейсхолдеры `⟦N⟧`;
- `protectCodes` — ASIN/UPC/годы/числа с единицами → плейсхолдеры;
- `restoreText` — возврат 1:1, чистка испорченных плейсхолдеров;
- `validateTranslation` — `nameRu` ≤ 200 символов, `descriptionRu` ≤ 2000, доля
  слов с кириллицей ≥ 0.3 (бренд остаётся латиницей — это норма).

Значение характеристики вне справочника принимается с пометкой `[ПРОВЕРИТЬ]` и
попадает в `warnings` — админ видит их в карточке и в деталях импорта.

### 4.2. Провайдеры

Цепочка `TRANSLATE_PROVIDER_CHAIN` (по умолчанию `zai,openai-compat`):

| Провайдер | Требования | Ошибка без настройки |
|---|---|---|
| `zai` | SDK `z-ai-web-dev-sdk` + файл `.z-ai-config` | `ProviderNotConfiguredError` → следующий провайдер |
| `openai-compat` | `TRANSLATE_BASE_URL` (Ollama, LM Studio, облако) | провайдер отфильтровывается как ненастроенный |

Сигналы различаются намеренно:

- **провайдер не настроен** (`ProviderNotConfiguredError`) — не поломка: провайдер
  пропускается, цепочка идёт дальше;
- **провайдер ответил ошибкой** (HTTP, таймаут, невалидный JSON) — настоящая
  ошибка, она попадает в лог и в сообщение об ошибке.

Если настроить перевод нечего (все провайдеры «не настроены»), стадия
пропускается: `translateProduct()` возвращает `null`, importer отвечает
`200 { translated: false, reason }`, сайт возвращает то же тело, а админка
показывает «Перевод недоступен» с причиной. Реальная ошибка провайдера после
исчерпания цепочки по-прежнему поднимается как `ScraperError` (500 → 502 у
прокси сайта) — тихая потеря ошибки недопустима.

### 4.3. Ручной перевод в админке

`POST /api/products/[id]/translate` (сайт) → `POST /api/translate` (importer) →
перевод применяется к товару: RU-имя, RU-описание, RU-бренд, RU-характеристики,
`translatedAt`, пересборка `searchTerms`. EN-оригинал (`sourceName`,
`sourceDescription`, `brandOriginal`) остаётся в базе.

Перевод — это LLM-вызов, поэтому прокси сайта ждёт дольше общего таймаута
(5 с): `IMPORTER_LONG_TIMEOUT_MS` (по умолчанию 180000 мс — заведомо больше
бюджета провайдера `TRANSLATE_TIMEOUT_MS` = 120 с). Тем же таймаутом идёт приём
фото-кандидата (`POST /api/importer/candidates/[id]/choose`): там importer
скачивает полноразмерный файл и конвертирует его.

## 5. Фото

Порядок источников (`src/worker/enrich-images.ts`):

1. `youloveit.com` — статья-кандидат с совпадением ≥ `IMAGE_AUTO_MATCH_THRESHOLD`;
2. `mattel.com` — только для брендов из ассортимента Mattel (поиск Firecrawl `/v2/search`);
3. исходный URL — прежний пайплайн `processImages`.

Матчинг (`src/lib/matching.ts`): token-based score `0.65 × пересечение + 0.35 × бренд`,
стоп-слова (`doll`, `toy`, годы).

Все найденные кандидаты сохраняются в `ImageCandidate`
(`auto` / `pending` / `chosen` / `rejected`) с превью 320px webp. Админ выбирает
фото в карточке товара («Фото из YouLoveIt»): `choose` скачивает фото в галерею
товара, `reject` убирает кандидата навсегда.

Поиск в YouLoveIt выполняет Python-сайдкар в режиме `--search`
(`services/youloveit-scraper/youloveit_scraper.py`).

## 6. API

Внутренний API сайта (HMAC, только importer):

| Метод | Путь | Назначение |
|---|---|---|
| `POST` | `/api/internal/catalog/drafts` | Создать черновик: EN-оригинал, `specs`, `sourceCodes`, `searchTerms` |
| `PATCH` | `/api/internal/catalog/products/[id]/scrape-data` | Обновить данные источника, RU-характеристики, `translatedAt` |
| `GET` | `/api/internal/catalog/spec-options` | Справочник RU-значений |

API importer'а (внутренний, подписанный):

| Метод | Путь | Назначение |
|---|---|---|
| `POST` | `/api/translate` | Перевод карточки (name/description/brand/specs) |
| `GET` | `/api/candidates?productId=N` | Кандидаты фото товара |
| `POST` | `/api/candidates/[id]/choose` | Принять кандидата (фото becomes товарным) |
| `POST` | `/api/candidates/[id]/reject` | Отклонить кандидата |

API сайта для админки:

| Метод | Путь | Назначение |
|---|---|---|
| `POST` | `/api/products/[id]/translate` | Перевести товар на русский |
| `POST` | `/api/products/[id]/refresh` | Обновить данные из источника |
| `POST` | `/api/products/[id]/publish` | Опубликовать (цена вручную) |
| `GET` | `/api/importer/candidates*` | Прокси к кандидатам importer'а |
| `POST` | `/api/importer/translate` | Прокси к переводу importer'а |

## 7. Схема importer'а

| Модель | Назначение |
|---|---|
| `Translation` | Кэш переводов: hash входа + версия шаблона → RU-результат |
| `ImageCandidate` | Кандидаты фото (youloveit / mattel) со счётом и превью |
| `ImportItem.details` | JSON: источник фото, источник описания, провайдер перевода, число значений «[ПРОВЕРИТЬ]» |

Миграции: `20261126213342_image_candidates`, `translation_cache`,
`20261127120000_import_item_details`.

## 8. Переменные окружения

Importer (`mini-services/importer/.env`):

```text
IMAGE_AUTO_MATCH_THRESHOLD=0.55      # порог авто-принятия кандидата фото
IMAGE_MAX_CANDIDATES_PER_ITEM=24     # сколько кандидатов сохранять на элемент
TRANSLATE_PROVIDER_CHAIN=zai,openai-compat
TRANSLATE_BASE_URL=                  # OpenAI-совместимый эндпоинт
TRANSLATE_API_KEY=                   # токен доступа (если нужен)
TRANSLATE_MODEL=
TRANSLATE_TIMEOUT_MS=120000
```

Сайт (`.env`):

```text
IMPORTER_URL=http://127.0.0.1:3001   # адрес importer'а для прокси
IMPORTER_LONG_TIMEOUT_MS=180000      # таймаут долгих операций (перевод, фото)
```

Шаблон — `mini-services/importer/.env.example` и `.env.example` в корне.
Секреты в репозиторий не попадают.

## 9. Админка

- блок «Фото из YouLoveIt» — выбор кандидата в карточке товара;
- кнопки «Перевести на русский» / «Перевести заново»;
- блок «Оригинал (EN)» — `sourceName`, `sourceDescription`, `brandOriginal`;
- группа характеристик «Производство» — год выпуска, страна, серия;
- чек-лист публикации: цена, фото, описание, категория — блокирующие;
  «перевод не выполнен» и «характеристики не заполнены» — мягкие предупреждения;
- детали импорта: источники фото/описания и провайдер перевода по каждому элементу.

## 10. Тесты

```text
bun run test:importer            # unit: шаблон перевода, оркестратор, провайдеры
bun run test:importer:integration
bun run test:site
bun run test:python              # режим --search сайдкара YouLoveIt
```

Новые файлы: `tests/unit/translate-template.test.ts`,
`tests/unit/translate-orchestrator.test.ts`, `tests/unit/translate-providers.test.ts`,
`tests/integration/translate-api.test.ts` (контракт мягкой стадии перевода),
`tests/site/product-translate.test.ts` (прокси перевода, таймауты, применение
перевода к товару).

## 11. Критерии готовности

- [x] Перевод названия/описания/характеристик на русский через цепочку провайдеров;
      без провайдеров стадия пропускается, импорт не ломается.
- [x] EN-оригинал и бренд источника сохраняются в базе; витрина показывает RU.
- [x] Поиск находит товар по RU, EN и транслиту.
- [x] Фото: приоритет youloveit → mattel (для Mattel-брендов) → исходный URL;
      все кандидаты доступны для ручного выбора.
- [x] Новые поля характеристик заполняются импортом и правятся в админке,
      показываются на витрине.
- [x] Цена и публикация — только вручную; ошибка стадии не ломает импорт.
- [x] Importer не обращается к БД каталога напрямую.
