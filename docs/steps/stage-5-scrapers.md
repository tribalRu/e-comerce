# Этап 5. Адаптеры скраперов

## 1. Цель этапа

Заменить `StubScraperAdapter` реальными адаптерами в
`mini-services/importer/src/lib/scrapers/`. Этап разделён на две части:

| Часть | Провайдер | Источники | Статус |
|---|---|---|---|
| 5a | Firecrawl | Mattel (`creations.mattel.com`) | реализовано |
| 5b | Crawlbase | Amazon, Walmart, Target | не реализовано |

В режиме `SCRAPER_MODE=real` источники из 5b получают адаптер-заглушку,
которая сразу бросает `ProviderNotConfiguredError` (без повторов).

## 2. Режимы

- `SCRAPER_MODE=stub` — детерминированная заглушка (`stub.ts`), используется
  в dev и в проверках Этапа 4. Поведение не меняется.
- `SCRAPER_MODE=real` — настоящие адаптеры:
  `mattel` → `MattelScraperAdapter`, `amazon`/`walmart`/`target` →
  `NotConfiguredScraperAdapter` (`ProviderNotConfiguredError`),
  `youloveit` → `ProviderNotConfiguredError` (адаптер появится вместе с 5b).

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
└── mattel.ts        # адаптер Mattel: JSON-LD → Open Graph/meta → HTML
```

Новые зависимости: только `cheerio` (парсинг HTML). Firecrawl вызывается
через `fetch`, SDK и LLM-извлечение не используются.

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

## 8. Ошибки и повторы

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

## 9. Сырые ответы

`logs/{source}/{timestamp}-{urlHash}.json` в корне importer
(`mini-services/importer/logs/`, каталог в `.gitignore`).

Содержимое: `source`, `url`, `fetchedAt`, провайдер, `statusCode`,
`creditsUsed`, `html`. Заголовки запроса/ответа и ключи не сохраняются.
Запись сырого ответа — best-effort: сбой записи не ломает импорт.

## 10. Фикстуры

Очищенные сырые ответы живых страниц сохраняются в
`mini-services/importer/tests/fixtures/{source}/` и используются в Этапе 7
(тесты парсинга без обращения к Firecrawl).

## 11. Критерии готовности 5a

- `SCRAPER_MODE=real` + Mattel URL → `NormalizedItem` с `name`, `brand`,
  `description`, `originalPrice` (number), `originalCurrency` (ISO).
- Валидация `normalizedItemSchema` в адаптере.
- Amazon/Walmart/Target в `real` → `ProviderNotConfiguredError`, `failed`,
  без повторов.
- `429`/`5xx`/таймаут → повтор; `401`/`402` → `failed` без повторов.
- Без `FIRECRAWL_API_KEY` → `failed` без повторов.
- Ключ не найден в `logs/` и в выводе процесса.
- `tsc --noEmit`, `eslint`, `next build` importer; `redis:smoke`.

## 12. Порядок реализации

1. `docs/steps/stage-5-scrapers.md` (этот файл).
2. `base.ts` (классы ошибок) и `processor.ts` (классификация).
3. `http.ts`, `normalize.ts`, `raw-response.ts`.
4. `firecrawl.ts`, `mattel.ts`, `index.ts`.
5. `env.ts`, `.env.example`, `.gitignore`, `cheerio`.
6. Mock-сервер для 429/5xx/401/402/таймаута, живые URL, фикстуры.
7. Интеграция `POST /api/imports` при `SCRAPER_MODE=real`.

## 13. Что остаётся на 5b

- `Crawlbase`-клиент и адаптеры Amazon/Walmart/Target.
- Решение по YouLoveIt (источник объявлен, но вне 5a).
- Общий ретрай на уровне провайдера не добавляем: повторами управляет BullMQ.
