# Этап 7. Админка импорта

## 1. Архитектура

UI импорта живёт в существующей админке сайта (`src/components/shop/admin/`,
единый роут `/?admin=1`). Importer остаётся только API и воркером: своей
админки и своих страниц у него нет.

Схема запроса:

```text
браузер → /api/importer/* (сайт, requireAdmin: cookie km_admin + Origin)
        → подписанный HMAC-запрос (INTERNAL_API_SECRET)
        → importer на 127.0.0.1:3001 → Import/ImportItem + BullMQ
```

- Importer слушает только `127.0.0.1` (порт наружу не публикуется).
- Cookie `km_admin` в importer больше не проверяется: importer авторизует
  только подпись запроса. Браузерные заголовки в importer не пересылаются.
- Сайт и importer используют общий `INTERNAL_API_SECRET` (≥ 32 символов).

## 2. Этап 7a. Бэкенд (выполнен)

### Importer: подпись

- `src/lib/internal-auth.ts`: заголовки `X-Internal-Timestamp` и
  `X-Internal-Signature`, HMAC-SHA256 над
  `${timestamp}.${METHOD}.${pathname}${search}.${sha256hex(body)}`.
- Окно ±60 секунд, `timingSafeEqual`, тело читается сырым текстом
  (лимит 64 КБ → 413), подпись проверяется до `JSON.parse`.
- Нет подписи или неверная/просроченная подпись → 401; секрет не задан → 503.
- `GET /api/health` остаётся без подписи.

### Importer: импорты и refresh

- `Import.kind` — `import | refresh`; `ImportItem` имеет статус `updated`.
- `GET /api/imports?limit=N` (20 по умолчанию, максимум 50): новые сверху,
  счётчики элементов по статусам, поле `kind`.
- `POST /api/imports`: не более `IMPORT_MAX_PER_HOUR` (по умолчанию 20)
  импортов `kind=import` за последний час → 429 `RATE_LIMITED`.
- `POST /api/refresh {productId, sourceUrl}`: создаёт импорт `kind=refresh`
  (1 элемент, `productId`, `status=pending`) и ставит задачу
  `jobId=import-{id}`. 409, если по товару уже есть элемент в
  pending/processing; 429 при `REFRESH_COOLDOWN_SECONDS` (300 по умолчанию).
- `SeenImage(productId, sourceUrl)` — исходные URL окончательно обработанных
  картинок. Refresh обрабатывает только URL, которых нет в `SeenImage`.
- Воркер refresh: без `lookup`/`createDraft`; `scraper.fetch` →
  `PATCH /api/internal/catalog/products/{id}/scrape-data` (originalPrice,
  originalCurrency, lastScrapedAt, `descriptionIfEmpty`) → `processImages`.
  Name и brand не отправляются, `price` не меняется. Элемент получает
  `updated`; 404 сайта → failed «Товар не найден».

### Сайт: внутренний API каталога

- `PATCH .../scrape-data` принимает `descriptionIfEmpty` и применяет его
  только к пустому описанию.
- `POST .../images` дописывает изображения после текущего максимума
  `sortOrder`, не меняет существующую главную, дедуплицирует по `sha256`
  и `url`, суммарно не более 12 фото на товар.

### Сайт: прокси и публикация

- `src/lib/importer-client.ts` — подписанный клиент (`IMPORTER_URL`,
  таймаут 5 с, одна попытка).
- `GET/POST /api/importer/imports`, `GET /api/importer/imports/[id]` —
  `requireAdmin`, тело до 16 КБ, ошибки: importer недоступен → 503
  `IMPORTER_UNAVAILABLE`; 4xx importer пробрасывается; 5xx → 502.
- `POST /api/products/[id]/refresh` — `requireAdmin`, товар должен иметь
  `sourceUrl` без `#`.
- `POST /api/products/[id]/publish` — проверки статуса, цены, фото,
  описания и категории; все нарушения сразу → 422
  `PUBLISH_CHECKS_FAILED`, `stock=0` — предупреждение.
- PUT черновика смягчает правила (`price ≥ 0`, 0–12 фото, пустое
  описание); замена галереи сохраняет `sha256` и `sourceUrl` по `url`.

## 3. Этап 7b. UI (отдельно)

- Вкладка «Импорт»: форма до 5 URL, список импортов с поллингом
  (`GET /api/importer/imports`), статус и счётчики.
- Вкладка «Черновики» (или фильтр `status=draft` в «Товарах»): карточки
  импортированных товаров, переход в существующую форму.
- В форме товара: статус, ссылка `sourceUrl`, read-only
  `originalPrice`/`originalCurrency`, кнопки «Обновить» и «Опубликовать».
- Все строки — русские, в коде; shadcn/ui, `useToast`, без SWR/react-query.

## 4. Критерии готовности

- Без подписи, с неверной, просроченной или подписью от другого пути —
  401; cookie `km_admin` доступа не даёт.
- Посторонние интерфейсы порт importer не видят.
- Браузер без админской cookie получает 401 от `/api/importer/*`;
  POST без Origin — 403; остановленный importer — 503 за < 6 с.
- Refresh обновляет данные источника, не трогает цену/name/brand,
  не возвращает удалённые администратором фото и не меняет главную.
- Публикация возвращает все нарушения сразу, успех меняет статус,
  повтор — 200 `alreadyPublished`, `stock=0` — warning.
- Сохранение черновика с ценой 0 и без фото проходит; `sha256`/`sourceUrl`
  сохраняются при замене галереи; правила published не изменились.
- `GET /api/products?status=draft` фильтрует только для админа.
