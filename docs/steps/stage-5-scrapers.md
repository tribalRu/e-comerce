# Этап 5. Адаптеры скраперов

## 1. Цель этапа

Заменить `StubScraperAdapter` реальными адаптерами в
`mini-services/importer/src/lib/scrapers/`. Этап разделён на три части:

| Часть | Провайдер | Источники | Статус |
|---|---|---|---|
| 5a | Firecrawl | Mattel (`creations.mattel.com`) | реализовано |
| 5b | Crawlbase | Amazon, Walmart, Target | реализовано |
| 5c | Python-сайдкар (`curl_cffi`) | YouLoveIt (`youloveit.com`) | реализовано |

В режиме `SCRAPER_MODE=real` источники из 5b работают через Crawlbase
(см. раздел 9), а не бросают `ProviderNotConfiguredError`.

## 2. Режимы

- `SCRAPER_MODE=stub` — детерминированная заглушка (`stub.ts`), используется
  в dev и в проверках Этапа 4. Поведение не меняется.
- `SCRAPER_MODE=real` — настоящие адаптеры:
  `mattel` → `MattelScraperAdapter` (Firecrawl),
  `amazon`/`walmart` → адаптеры Crawlbase со встроенным экстрактором,
  `target` → адаптер Crawlbase с собственным разбором HTML,
  `youloveit` → `YouLoveItScraperAdapter` (Python-сайдкар).

Без `CRAWLBASE_TOKEN` источники 5b завершаются `ProviderNotConfiguredError`
(без повторов); без `FIRECRAWL_API_KEY` — Mattel, без venv — YouLoveIt.
Отсутствие ключа одного провайдера не мешает остальным источникам.

## 3. Файлы

```text
mini-services/importer/src/lib/scrapers/
├── base.ts          # NormalizedItem, zod-схема, классы ошибок, интерфейс адаптера
├── index.ts         # getScraper(source): stub | real
├── stub.ts          # заглушка для SCRAPER_MODE=stub
├── http.ts          # общий fetch: таймаут 30 с, лимит 5 МБ, классификация ошибок
├── normalize.ts     # общая нормализация значений и URL картинок
├── raw-response.ts  # сохранение сырого ответа в logs/{source}/...
├── firecrawl.ts     # клиент Firecrawl v2 (fetch, без SDK)
├── mattel.ts        # адаптер Mattel: JSON-LD → Open Graph/meta → HTML
├── crawlbase.ts     # клиент Crawlbase (Crawling API): token/url/scraper, cb_status
├── extractor.ts     # общие помощники для JSON-экстракторов Crawlbase
├── amazon.ts        # адаптер Amazon: встроенный экстрактор amazon-product-details
├── walmart.ts       # адаптер Walmart: встроенный экстрактор walmart-product-details
├── target.ts        # адаптер Target: Crawlbase отдаёт HTML, разбираем сами
├── html-product.ts  # общий разбор HTML страницы товара (JSON-LD → meta → DOM)
└── youloveit.ts     # адаптер YouLoveIt: spawn Python-скрипта + маппинг JSON

services/youloveit-scraper/
├── youloveit_scraper.py   # чистый parse_page + сеть + CLI (--stdout-json)
├── requirements.txt       # точные версии curl_cffi, beautifulsoup4, lxml
├── README.md              # venv на Windows и Debian, контракт JSON
├── tests/                 # pytest на сохранённом HTML (без сети)
└── fixtures/              # gzip-HTML обеих живых страниц
```

Новые зависимости importer'а: `cheerio` (Mattel, Target). YouLoveIt новых
npm-пакетов не требует: вызывается `node:child_process`.

## 4. Контракт NormalizedItem

Совпадает с `normalizedItemSchema` в `base.ts` (валидация — в каждом адаптере):

```ts
interface NormalizedItem {
  name: string;                 // trim, 1..200
  brand?: string;               // 1..80
  description?: string;         // до 20 000
  originalPrice?: number;       // number (Float), без конвертации валют
  originalCurrency?: string;    // ISO-код верхним регистром: USD, EUR
  images: NormalizedImage[];    // до 50, только http/https, без дублей
  sourceUrl: string;            // абсолютный URL товара
  source: string;               // amazon | walmart | target | mattel | youloveit
}

interface NormalizedImage {
  url: string;                  // абсолютный http/https, до 2048
  alt?: string;
}
```

Отсутствие цены или картинок — не ошибка: импорт продолжится, `price` на
сайте останется 0, а `originalPrice` не заполнится.

## 5. Firecrawl: проверенный контракт (5a)

Сверено реальным вызовом 18.11.2026:

- `POST https://api.firecrawl.dev/v2/scrape`
- авторизация: `Authorization: Bearer <FIRECRAWL_API_KEY>`
- тело: `{ "url": "<товар>", "formats": ["rawHtml"], "onlyMainContent": false }`
- ответ `200`: `{ success: true, data: { rawHtml: string, metadata: {...} } }`
- расход кредитов: `data.metadata.creditsUsed` (1 на страницу)
- в `metadata`: `statusCode`, `title`, `url`, `sourceURL`, `contentType`,
  `proxyUsed`, `cacheState`

Ошибки провайдера: `400`, `402`, `403`, `429`, `500`, `503`; тело содержит
`error`/`code`. Текст ошибки провайдера в `ImportItem.error` не попадает
целиком — только короткое сообщение нашего класса.

## 6. Порядок извлечения данных (Mattel)

1. JSON-LD `script[type="application/ld+json"]`, объект `Product` (или внутри
   `@graph`):
   - `name`, `brand.name`, `description`, `image` (строка, массив или
     `ImageObject.contentUrl`/`image`), `offers` (объект или массив):
     `price`, `priceCurrency`.
2. Open Graph и meta: `og:title`, `og:description`, `og:image`,
   `og:url`, `product:price:amount`, `product:price:currency`,
   `twitter:image`.
3. HTML-селекторы (cheerio): `h1`, `[itemprop="name"]`,
   `[itemprop="price"]`/`content`, `.price`, картинки галереи товара.

Если после всех источников нет `name` — `InvalidScrapedDataError`.
Если `rawHtml` пустой или не парсится — тоже `InvalidScrapedDataError`.

На проверенных страницах Mattel цена есть только в JSON-LD
(`offers.price` + `offers.priceCurrency`), `product:price:*` в meta нет —
поэтому JSON-LD обязан быть первым источником.

## 7. Нормализация (normalize.ts)

- `trim` и схлопывание повторных пробелов/переводов строк.
- Цена: строка вида `"$80.00"`, `"1,234.56"`, `"1.234,56"` → `number`;
  запятая как десятичный разделитель поддерживается.
- Валюта: `$` → `USD`, `€` → `EUR`, `£` → `GBP`; иначе — верхний регистр,
  только буквы (ISO-4217).
- Картинки: относительные URL → абсолютные от `sourceUrl`; протокол-relative
  (`//cdn/...`) → `https:`; отбрасываются `data:`, `javascript:`, `ftp:` и
  пустые; дубликаты удаляются по URL; максимум 50.
- Ссылки на товар и картинки не проксируются и не переписываются.

## 8. Ошибки и повторы (5a)

| Ситуация | Класс | Повтор |
|---|---|---|
| `429` от Firecrawl | `RateLimitError` | да |
| `5xx`, таймаут 30 с, сетевая ошибка | `ScraperError` | да |
| `401`/`403` (ключ отклонён) | `ProviderAuthError` | нет |
| `402` (закончились кредиты) | `ProviderQuotaError` | нет |
| Нет `FIRECRAWL_API_KEY` | `ProviderNotConfiguredError` | нет |
| Пустой/непарсящийся HTML, нет `name` | `InvalidScrapedDataError` | нет |
| `400`/`404` от Firecrawl | `InvalidScrapedDataError` | нет |
| Нет цены или картинок | — | не ошибка |

`ProviderAuthError`, `ProviderQuotaError`, `ProviderNotConfiguredError`
обрабатываются в `classifyError` (`worker/processor.ts`) как неретраибельные:
элемент сразу `failed`, задача не перезапускается.

Ключ не попадает ни в логи (pino `redact`), ни в `ImportItem.error`, ни в
сохранённые сырые ответы.

## 9. Crawlbase: Amazon, Walmart, Target (5b)

### 9.1 Проверенный контракт

Сверено с документацией провайдера (docs.crawlbase.com/docs/status-codes и
/docs/scrapers/*), 25.11.2026:

- `GET https://api.crawlbase.com/?token=<token>&url=<url-encoded>`;
- `GET https://api.crawlbase.com/?token=<token>&url=<url-encoded>&scraper=<name>`;
- ключ передаётся только в query-параметре `token`; в логи, ошибки и сырые
  ответы попадает адрес без токена;
- тело ответа — JSON встроенного экстрактора или HTML страницы;
- заголовки ответа: `cb_status` (вердикт Crawlbase), `original_status`
  (HTTP-статус целевого сайта), `url` (финальный URL после редиректов);
- таймаут обхода — `CRAWLBASE_TIMEOUT_MS` (по умолчанию 90 000: провайдер
  рекомендует не меньше 90 с, среднее время ответа 4–10 с).

### 9.2 Выбор экстрактора

| Источник | Параметр `scraper` | Тело ответа |
|---|---|---|
| Amazon | `amazon-product-details` | JSON экстрактора |
| Walmart | `walmart-product-details` | JSON экстрактора |
| Target | — (не задан) | HTML страницы |

Встроенного экстрактора для Target у Crawlbase нет, поэтому Target получает
обычный HTML и разбирается общим модулем `html-product.ts` (JSON-LD → Open
Graph/meta → DOM), как Mattel. Селекторы Target — `data-test`
(`product-title`, `product-price`, `product-description`, `product-image`);
для Target DOM-селекторы важнее Open Graph: `og:title` содержит название
магазина вместе с названием товара.

### 9.3 Формат ответа экстракторов

Живой вызов провайдера (25.11.2026) показал: встроенный экстрактор возвращает
не «плоский» объект, а «конверт» — служебные поля обхода и данные товара в
`body`:

```json
{
  "original_status": 200,
  "pc_status": 200,
  "cb_status": 200,
  "url": "https://www.amazon.com/dp/B0CHX2XFLN",
  "domain_complexity": "moderate",
  "body": { "name": "...", "mainImage": "...", "images": ["..."] }
}
```

Документация провайдера описывает «плоский» ответ, поэтому разбор
(`extractor.ts`) поддерживает оба варианта: если `body` нет, полезной
нагрузкой считается корень ответа. Статусы обхода дублируются в теле ответа —
они учитываются наравне с заголовками (`assertCrawlbaseVerdict`).

Имена полей в живом ответе — camelCase, в документации — snake_case, поэтому
адаптеры ищут оба варианта (`mainImage`/`main_image`, `rawPrice`/`price`).

Amazon (`amazon-product-details`), поля в `body`:

| Поле | Значение |
|---|---|
| `name` | название товара (обязательное) |
| `brand` | бренд |
| `price` / `rawPrice` | текущая цена источника (может быть `null`) |
| `originalPrice` | цена до скидки — не сохраняется |
| `currency` | валюта (может быть `null`) |
| `mainImage` | главное фото |
| `highResolutionImages`, `images` | остальные фото |
| `features`, `description` | особенности и описание |
| `canonicalUrl`, `asin`, `parentAsin` | идентификаторы товара |

Walmart (`walmart-product-details`), поля в `body`:

| Поле | Значение |
|---|---|
| `title` | название товара (обязательное) |
| `brand` | бренд (у Walmart часто это «Visit the … Store») |
| `price` | текущая цена источника |
| `currency` | валюта |
| `thumbnail` | главное фото |
| `images` | остальные фото |
| `description`, `features` | описание и особенности |
| `soldBy`, `ratings`, `reviewsCount` | продавец и рейтинг |

### 9.4 Маппинг в NormalizedItem

- `name` ← `name` (Amazon) / `title` (Walmart); нет названия —
  `InvalidScrapedDataError` (повтор не поможет).
- `brand` ← `brand` (до 80 символов).
- `description` ← `description` + список `features` (по строке на пункт).
- `originalPrice` ← текущая цена источника (`price`), без конвертации.
- `originalCurrency` ← валюта из строки цены (`$` → `USD`).
- `images` ← `mainImage` + `highResolutionImages` + `images` (Amazon),
  `thumbnail` + `images` (Walmart); относительные URL → абсолютные,
  дубликаты по URL убираются.
- `original_price` Walmart (цена до скидки) не сохраняется: в `originalPrice`
  попадает та цена, которую видит покупатель.
- Target: те же правила, но из HTML (общий модуль `html-product.ts`).
- Результат валидируется `normalizedItemSchema` в каждом адаптере.

### 9.5 Статусы и классы ошибок

HTTP-статус (уровень API):

| Ситуация | Класс | Повтор |
|---|---|---|
| `400` — некорректный запрос | `InvalidScrapedDataError` | нет |
| `401`/`403` — токен или аккаунт отклонён | `ProviderAuthError` | нет |
| `402` — исчерпан лимит | `ProviderQuotaError` | нет |
| `429` — rate limit | `RateLimitError` | да |
| `500`/`503`/`504`/`520` — временная ошибка | `ScraperError` | да |
| Нет `CRAWLBASE_TOKEN` | `ProviderNotConfiguredError` | нет |

cb_status (вердикт обхода; HTTP 200 или 520):

| cb_status | Значение | Класс | Повтор |
|---|---|---|---|
| `200` | страница получена | — | — |
| `207` | пустое тело | `InvalidScrapedDataError` | нет |
| `704` | сайт ответил ошибкой (`original_status`) | `ScraperError`; `InvalidScrapedDataError`, если 404/410 | да / нет |
| `705` | сайт ответил 403 | `ScraperError` | да |
| `706` | сайт ответил 429 | `RateLimitError` | да |
| `503` | распознан блок или капча | `ScraperError` | да |
| `595` | не найден `css_click_selector` | `InvalidScrapedDataError` | нет |
| `599` и прочие | внутренняя ошибка Crawlbase | `ScraperError` | да |

При `cb_status = 200` и `original_status` 404/410 (товара по такому URL нет) —
`InvalidScrapedDataError` без повторов.

Статусы `cb_status` и `original_status` читаются и из заголовков ответа, и
из тела JSON-ответа (конверт экстрактора, см. 9.3): один и тот же вердикт
не должен зависеть от того, откуда провайдер его прислал.

### 9.6 Переменные окружения

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `CRAWLBASE_TOKEN` | — | токен Crawlbase (обязателен для источников 5b) |
| `CRAWLBASE_BASE_URL` | `https://api.crawlbase.com` | адрес Crawling API (в тестах — mock-сервер) |
| `CRAWLBASE_TIMEOUT_MS` | `90000` | таймаут обхода, мс |

### 9.7 Тесты

Unit-тесты на локальном mock-сервере (живые вызовы провайдера не выполняются):
`tests/unit/scrapers/{crawlbase,extractor,amazon,walmart,target}.test.ts` —
query-параметры запроса, классификация `cb_status` и HTTP-статусов (в том числе
статусов из тела ответа), разбор «конверта» экстрактора (`extractor.ts`),
маппинг полей экстракторов в обоих форматах ответа, отсутствие токена в логах и
сырых ответах, разбор HTML Target.

## 10. YouLoveIt: Python-сайдкар (5c)

### 10.1 Почему Python

`youloveit.com` проверяет TLS-отпечаток клиента. `curl_cffi` с
`impersonate="chrome"` уже проверен на живых страницах, поэтому разбор
страницы остаётся в Python, а importer вызывает скрипт дочерним процессом.
HTTP-сервис не поднимается: один вызов — один процесс.

### 10.2 Запуск из importer

- `node:child_process.spawn` без `shell`, аргументы массивом:
  `[script, "--stdout-json", "--", url]`. Разделитель `--` гарантирует, что
  URL, начинающийся с `-`, не станет флагом.
- Интерпретатор: `YOULOVEIT_PYTHON`, иначе
  `services/youloveit-scraper/.venv/Scripts/python.exe` (Windows) или
  `services/youloveit-scraper/.venv/bin/python` (остальные ОС);
  путь строится от корня монорепо через `paths.ts`.
- Окружение дочернего процесса минимальное: `PATH`, `SYSTEMROOT` и `TEMP`
  (Windows), `LANG`, `PYTHONUTF8=1`, `PYTHONIOENCODING=utf-8`.
  Секреты importer не передаются.
- Таймаут `YOULOVEIT_TIMEOUT_MS` (по умолчанию 60 000). По истечении процесс
  убивается вместе с дочерними: `taskkill /PID <pid> /T /F` на Windows,
  detached-группа и `process.kill(-pid)` на Linux.
- `stdout` читается как UTF-8 с лимитом 2 МБ; логи скрипта идут в `stderr`.

### 10.3 JSON-контракт `--stdout-json`

Один объект в stdout, без файлов и без скачивания картинок; код выхода 0 при
выведенном JSON. Логи — только в stderr, без эмодзи.

Успех:

```json
{
  "ok": true,
  "url": "https://www.youloveit.com/dolls/...html",
  "title": "Название статьи",
  "release_date": "November 5, 2026",
  "price": { "amount": 33.0, "currency": "USD" },
  "description": "текст абзацев",
  "items": [
    {
      "title": "Название куклы",
      "key": "nazvanie-kukly",
      "image_urls": ["https://www.youloveit.com/uploads/..."],
      "credited_image_urls": [],
      "retailer_urls": ["https://amzn.to/..."]
    }
  ],
  "extra_image_urls": []
}
```

`release_date`, `price`, `description` могут быть `null`. `items` непустой.
`extra_image_urls` — фото вне разделов страницы линейки (сравнения, коробки,
фото коллекционеров). Они сохраняются только в сыром ответе и в
`NormalizedItem` не попадают. Для страницы одной куклы `extra_image_urls`
пустой, а подписанные фото лежат в `credited_image_urls` элемента. Ошибка:

```json
{
  "ok": false,
  "error": {
    "kind": "rate_limited",
    "status": 429,
    "message": "кратко, без секретов"
  }
}
```

### 10.4 Классификация ошибок Python → importer

| `kind` | Причина | Класс importer | Повтор |
|---|---|---|---|
| `rate_limited` | HTTP 429 | `RateLimitError` | да |
| `blocked` | HTTP 403 или challenge-страница | `ScraperError` | да |
| `upstream` | HTTP 5xx | `ScraperError` | да |
| `network` | таймаут, DNS, обрыв | `ScraperError` | да |
| `not_found` | HTTP 404 | `InvalidScrapedDataError` | нет |
| `invalid` | нет `h1`, разбор не удался | `InvalidScrapedDataError` | нет |
| — | нет интерпретатора/venv | `ProviderNotConfiguredError` | нет |
| — | невалидный/отсутствующий JSON, пустой `items` | `InvalidScrapedDataError` | нет |
| — | `items.length > 1` | `InvalidScrapedDataError` («Страница описывает несколько товаров (N): импорт линеек пока не поддерживается») | нет |

### 10.5 Правила разбора статьи

Проверяются на реальном HTML обеих страниц (фикстуры), а не принимаются на
веру.

- **Основная ссылка ритейлера**: блок «You can get it here» или
  «You can get … doll here». Региональные блоки («Collectors from …») в
  определение товара не входят. Дубли по URL схлопываются.
- **Несколько товаров** = два и более различных основных URL, и у каждого
  свой раздел с названием и рядом фото. Страница Barbie (основная ссылка +
  Канада) — один товар; страница линейки (список в начале + разделы) — пять.
- **Раздел линейки**: название + блок ссылок на ритейлера + непрерывный ряд
  фото сразу после блока — до первой текстовой строки. Внеразделные блоки
  (сравнения, коробки, фото коллекционеров) в `items` не попадают: их фото
  складываются в `extra_image_urls` верхнего уровня (только сырой ответ).
  `credited_image_urls` элемента линейки остаётся пустым, если подписанные
  фото не принадлежат конкретному разделу.
- **Подпись** (начало группы `credited`): «Photos from…», «New pictures
  from…», «First look from…», «In real life photos from…», «Photos of the
  boxes from…», подпись со ссылкой на instagram/tiktok/ebay и т.п. Строки
  «Price: …» и «Release date: …» подписями не являются и `credited` не
  начинают.
- **Основные фото** — фото тела статьи до первой подписи; фото после
  подписей — `credited_image_urls`. Для страницы одной куклы основные фото
  идут в `image_urls`, для раздела линейки — фото ряда раздела.
- **Полноразмерность**: если `<img>` обёрнут в `<a href>` на файл — берётся
  `href`; иначе путь без `/medium/`. Только домен `youloveit.com` и путь
  `/uploads/`, абсолютные URL, порядок как на странице (не `set`), без
  дублей: миниатюра и оригинал одной картинки — одна картинка.
- **Мусор**: картинки внутри ссылки на HTML-статью или внутри блока
  «Related News» (даже без `/medium/`), логотипы, иконки, смайлы, спрайты,
  аватары, пиксели счётчиков.
- **Цена**: строка вида «Price: $33.00» в середине или конце статьи;
  отсутствие цены, «TBA», другая валюта — не ошибка, `price = null` или
  распознанная валюта.
- **Дата**: «Release date: …» может отсутствовать.

### 10.6 Маппинг в `NormalizedItem`

- `name` ← `title` (проверенный `h1` статьи/раздела).
- `images` ← `normalizeImages(image_urls)`; при
  `YOULOVEIT_INCLUDE_CREDITED_PHOTOS=true` — `image_urls` +
  `credited_image_urls` (по умолчанию `false`).
- `originalPrice`/`originalCurrency` ← `price` (если есть).
- `description` ← `description` только при
  `YOULOVEIT_INCLUDE_DESCRIPTION=true` (по умолчанию `false`).
- `brand` не заполняется; `source` = `youloveit`; `sourceUrl` — нормализованный
  URL статьи из `ImportItem`.
- `release_date`, `retailer_urls`, `credited_image_urls`, `extra_image_urls`
  и полный `description` всегда сохраняются в сыром ответе через
  `raw-response.ts`.
- Результат валидируется `normalizedItemSchema`.
- Раскрытие одной статьи в несколько товаров в этот этап не входит: при
  `items.length > 1` импорт падает с понятной ошибкой без повторов.

### 10.7 Переменные окружения

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `YOULOVEIT_PYTHON` | `.venv/Scripts/python.exe` / `.venv/bin/python` | интерпретатор |
| `YOULOVEIT_TIMEOUT_MS` | `60000` | таймаут процесса |
| `YOULOVEIT_INCLUDE_CREDITED_PHOTOS` | `false` | добавлять credited-фото в `images` |
| `YOULOVEIT_INCLUDE_DESCRIPTION` | `false` | заполнять `description` |

Воркер при старте в режиме `real` проверяет доступность интерпретатора и
пишет предупреждение, если Python/venv не найдены. Воркер при этом не падает,
`/api/health` не затрагивается.

### 10.8 Развёртывание (Debian 13)

```bash
apt install python3-venv
python3 -m venv services/youloveit-scraper/.venv
services/youloveit-scraper/.venv/bin/pip install -r services/youloveit-scraper/requirements.txt
```

`.venv` создаётся на самом сервере и не копируется с Windows (разные
бинарники и shebang). На Windows venv — `Services\...` через
`python -m venv`; интерпретатор подхватывается по умолчанию.

### 10.9 Фикстуры и тесты

- HTML обеих живых страниц сжимается gzip; из него удаляются `<script>`,
  `<style>` и счётчики, разметка статьи сохраняется. После очистки офлайн-
  тесты обязаны проходить: иначе очистка затронула данные.
- pytest без сети: название, число кукол, фото каждой, порядок, отсутствие
  миниатюр, отсутствие превью Related News и подписанных фото в
  `image_urls`, цена, дата, описание, страница без цены, пустая страница,
  не-ASCII название.

## 11. Сырые ответы

`logs/{source}/{timestamp}-{urlHash}.json` в корне importer
(`mini-services/importer/logs/`, каталог в `.gitignore`).

Содержимое: `source`, `url`, `fetchedAt`, провайдер, `statusCode`,
`creditsUsed`, `html`. Для YouLoveIt — нормализованный JSON скрипта целиком
(`title`, `release_date`, `price`, `description`, `items`), без HTML и без
окружения. Для Amazon и Walmart — JSON встроенного экстрактора Crawlbase
(`data`, без ключа и без заголовков ответа); для Target — HTML страницы.
Заголовки запроса/ответа и ключи не сохраняются. Запись сырого ответа —
best-effort: сбой записи не ломает импорт.

## 12. Фикстуры

Очищенные сырые ответы живых страниц сохраняются в
`mini-services/importer/tests/fixtures/{source}/` (Mattel — JSON) и в
`services/youloveit-scraper/fixtures/` (YouLoveIt — gzip-HTML; распаковка в
тестах на лету) и используются в Этапе 7 (тесты парсинга без сети).

Для источников 5b фикстуры — это JSON-ответы встроенных экстракторов Crawlbase
(`amazon-product-details`, `walmart-product-details`) и сохранённый HTML
Target. До первого живого вызова (токена у разработчика нет) парсеры проверяются
unit-тестами на mock-сервере с теми же формами ответа.

## 13. Критерии готовности

### 5a

- `SCRAPER_MODE=real` + Mattel URL → `NormalizedItem` с `name`, `brand`,
  `description`, `originalPrice` (number), `originalCurrency` (ISO).
- Валидация `normalizedItemSchema` в адаптере.
- Amazon/Walmart/Target в `real` обслуживаются адаптерами Crawlbase (5b).
- `429`/`5xx`/таймаут → повтор; `401`/`402` → `failed` без повторов.
- Без `FIRECRAWL_API_KEY` → `failed` без повторов.
- Ключ не найден в `logs/` и в выводе процесса.
- `tsc --noEmit`, `eslint`, `next build` importer; `redis:smoke`.

### 5b

- `SCRAPER_MODE=real` + Amazon URL → `NormalizedItem` с `name`, `brand`,
  `description`, `originalPrice` (number), `originalCurrency` (ISO), фото.
- Walmart: `title` → `name`, текущая цена (`original_price` не берётся).
- Target: HTML без встроенного экстрактора разбирается нашими селекторами
  (`data-test`) и общим модулем HTML-продукта.
- Запрос уходит на `https://api.crawlbase.com/` с параметрами `token`, `url`,
  `scraper` (`amazon-product-details`, `walmart-product-details`).
- Валидация `normalizedItemSchema` в каждом адаптере.
- `cb_status` 704/705/706/503/595/599 и HTTP-статусы API дают нужный класс
  ошибки; `429`/`5xx`/таймаут → повтор, `401`/`402`/`400` → `failed`
  без повторов.
- Без `CRAWLBASE_TOKEN` → `ProviderNotConfiguredError`, `failed`, без
  повторов; остальные источники продолжают работать.
- Токен не найден в `logs/` и в выводе процесса.
- Unit-тесты на mock-сервере зелёные (живые вызовы провайдера не нужны).
- `tsc --noEmit`, `eslint`, `next build` importer.

### 5c

- pytest зелёный, без сети.
- Живой прогон обеих страниц через `--stdout-json`: JSON валиден, на диск
  ничего не записано.
- Barbie: один товар, основные фото без миниатюр, без Related News и без
  credited-фото, `price` 33.00 USD, даты нет.
- Линейка: пять разделов, у каждого — свои основные фото; внеразделные
  блоки не попали.
- TS-адаптер: каждый `kind` → нужный класс ошибки; таймаут убивает процесс с
  потомками; мусор/oversize stdout; нет интерпретатора → `ProviderNotConfiguredError`
  без повторов; несколько `items` → `InvalidScrapedDataError` без повторов.
- Интеграция: Barbie → черновик `draft`, `price = 0`, `originalPrice = 33`,
  `USD`; линейка → `failed` с понятным сообщением, `attemptsMade = 1`;
  повтор Barbie → `skipped`.
- URL со спецсимволами и значения, начинающиеся с `-`, не выполняют лишнего;
  в окружении дочернего процесса нет секретов.
- `tsc --noEmit`, `eslint`, `next build` importer; `redis:smoke`.

## 14. Порядок реализации

1. `docs/steps/stage-5-scrapers.md` (этот файл).
2. 5a: `base.ts` (классы ошибок) и `processor.ts` (классификация).
3. 5a: `http.ts`, `normalize.ts`, `raw-response.ts`.
4. 5a: `firecrawl.ts`, `mattel.ts`, `index.ts`.
5. 5a: `env.ts`, `.env.example`, `.gitignore`, `cheerio`.
6. 5a: mock-сервер, живые URL, фикстуры, интеграция `POST /api/imports`.
7. 5b: `crawlbase.ts` (клиент, cb_status), `extractor.ts`.
8. 5b: `amazon.ts`, `walmart.ts`, общий `html-product.ts` + `target.ts`.
9. 5b: `index.ts`, env, `.env.example`, unit-тесты на mock-сервере.
10. 5c: живой HTML обеих страниц → фикстуры → таблица групп изображений
   (согласование до правки фильтрации).
11. 5c: `parse_page`, `--stdout-json`, ошибки, `requirements.txt`, README,
   pytest.
12. 5c: `youloveit.ts`, env, `index.ts`, предупреждение воркера, интеграция и
   проверки.

## 15. Что остаётся далее

- Раскрытие статьи YouLoveIt в несколько товаров (линейки) — вне 5c:
  сейчас это `InvalidScrapedDataError` без повторов.
- Этап 6: скачивание картинок, sha256 и `registerImages`; сейчас `images`
  из `NormalizedItem` только валидируются.
- Общий ретрай на уровне провайдера не добавляем: повторами управляет BullMQ.
