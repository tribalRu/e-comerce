# Этап 6. Image Pipeline

## 1. Цель

Скачивать изображения из `NormalizedItem`, безопасно конвертировать их в WebP,
складывать в Storage и регистрировать в каталоге сайта через внутренний API.

## 2. Файлы

```text
mini-services/importer/src/lib/images/
├── index.ts       — processImages(), отбор кандидатов, дедуп, регистрация
├── downloader.ts  — HTTP-загрузка, SSRF-защита, лимиты
├── hash.ts        — sha256 исходных байт
└── converter.ts   — sharp: EXIF, resize, WebP
```

`dedupe.ts` не нужен: дубликаты схлопываются по `sha256` внутри товара, а
повторная регистрация того же `sha256` игнорируется сайтом. Имя файла
детерминировано — `{sha256}.webp`, поэтому повторная загрузка идемпотентна.

## 3. Контракт

`ProductImage.sourceUrl` и `ProductImage.sha256` уже есть в схеме сайта.
Importer не пишет в каталог напрямую:

- файл кладётся в Storage по ключу `{sha256}.webp`;
- `siteApi.registerImages(productId, images)` одним вызовом получает
  `url`, `sha256`, `sourceUrl`, `sortOrder`, `isMain`;
- сайт сам дедуплицирует по `sha256` в рамках товара, выставляет `isMain`
  первой картинке и синхронизирует `Product.image` с главной.

URL регистрации — результат `Storage.getPublicImageUrl()`. Для
`STORAGE_DRIVER=local` это `/images/uploads/{sha256}.webp`.

## 4. Алгоритм processImages(item, productId)

1. Взять `item.images` в порядке страницы. Просматривать не более
   `2 × IMAGE_MAX_PER_ITEM` кандидатов, остановиться после набора
   `IMAGE_MAX_PER_ITEM` валидных. Мелкие, битые и неудачные кандидаты
   пропускаются, следующие по порядку пробуются.
2. Скачивать до 3 картинок параллельно.
3. Для каждой успешной загрузки посчитать `sha256` исходных байт.
4. Дубликаты по `sha256` внутри товара схлопнуть до конвертации.
5. Конвертировать строго по одной: sharp, `limitInputPixels: 40_000_000`,
   `sharp.cache(false)`, `sharp.concurrency(2)`, `.rotate()` (EXIF),
   вписать в 1600×1600 без увеличения, WebP q80. Анимированный GIF — только
   первый кадр. Картинки с короткой стороной меньше 200 px отбрасываются.
6. Загрузить `{sha256}.webp` с `Content-Type: image/webp`.
7. После обработки всех кандидатов один раз вызвать `registerImages`.
   `sortOrder` — порядок принятых картинок, `isMain` — у первой.
8. Если валидных картинок нет, регистрацию не вызывать: товар остаётся
   созданным без фото.

## 5. Загрузка и SSRF

- Только `http:`/`https:`. IP-литералы проверяются до соединения после
  нормализации `new URL()`: `127.0.0.0/8`, `10/8`, `172.16/12`,
  `192.168/16`, `169.254/16`, `100.64/10`, `0.0.0.0`, `::1`, `fc00::/7`,
  `fe80::/10`, IPv4-mapped IPv6, `localhost` и `*.localhost`. Учитываются
  десятичная и шестнадцатеричная формы IPv4.
- Для доменных имён проверка идёт в `connect.lookup` undici Agent: резолвятся
  все адреса, при любом запрещённом соединение отклоняется. Тот же адрес
  используется для подключения, поэтому DNS rebinding не проходит.
- Каждый редирект (максимум 3) заново проверяется тем же правилом.
- Заголовки: браузерный User-Agent, `Referer` = origin `sourceUrl` товара,
  `Accept: image/*`.
- Content-Type:
  - `image/*` (кроме `image/svg+xml`) — принимается только при совпадении
    magic bytes (jpeg, png, webp, gif, avif); иначе `unsupported_format`;
  - отсутствует, `application/octet-stream` или `binary/octet-stream` —
    принимается только при совпадении magic bytes; иначе
    `missing_content_type_invalid_body`/`unsupported_format`;
  - любой другой явный тип (`text/html`, `image/svg+xml` и т.п.) отклоняется
    независимо от тела: `non_image_content_type` (или `blocked_html`, если
    тело — HTML-страница).
- HTTP-ошибки логируются как `http_NNN` (например, `http_403`). HTML-заглушка
  вместо картинки — `blocked_html`. Защита не обходится; меняются только
  Referer/User-Agent/Accept.
- Таймаут 30 с на файл, общий бюджет 90 с на товар, потоковый лимит 10 МБ.
- Исключение для локальных тестов — `IMAGE_ALLOW_PRIVATE_HOSTS=true`.
  При `NODE_ENV=production` это значение запрещено валидацией env.

## 6. Интеграция с воркером

`processImages` вызывается в `worker/processor.ts` только для элементов,
которые стали `created` после успешного `createDraft`. Для `skipped` и
`failed` pipeline не запускается.

Любая ошибка pipeline логируется и не меняет статус элемента, не переводит
его в `pending` и не вызывает повтор задачи. Товар остаётся `created` без
фото или с уже загруженной частью. Итог пишется одной строкой: сколько
скачано, отброшено (с причинами и Content-Type каждой причины), загружено и
зарегистрировано; URL в логах без query.

У воркера явно задан `lockDuration: 120_000`, чтобы длинная обработка
5 URL × 8 картинок не приводила к stalled.

## 7. Ограничение S3

Регистрация `/images/uploads/{sha256}.webp` работает при
`STORAGE_DRIVER=local`: файл лежит в `public/images/uploads`, сайт отдаёт его
по этому пути, а внутренний API и `IMAGE_PATTERN` принимают такой URL.
Для S3 потребуется отдельная доработка: `S3Storage.getPublicImageUrl()`
возвращает абсолютный URL, который текущая валидация сайта не принимает.
Пока S3 не используется.

## 8. Проверки

- Mock-сервер с jpeg/png/webp/oversize/svg/html/icon/EXIF/animated gif:
  успешные ветки, лимиты, причины отбросов, Referer/UA, дубликаты.
- Отсутствующий Content-Type (как у nginx YouLoveIt) и
  `application/octet-stream`: принимаются только по magic bytes; HTML и SVG
  под этими типами отклоняются.
- SSRF-таблица: IP-литералы, decimal/hex, IPv4-mapped IPv6, `localhost`,
  DNS-в-приватный адрес, редирект на приватный адрес.
- Медленный mock-сервер и BullMQ: задача дольше 30 с не становится stalled
  при `lockDuration: 120_000`.
- Живые Mattel и YouLoveIt: файлы WebP, `ProductImage` с `sourceUrl/sha256`,
  `isMain`, `Product.image`, отсутствие дублей при повторе.
- `tsc --noEmit`, eslint, `next build`, `redis:smoke`.
