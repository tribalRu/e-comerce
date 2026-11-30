# Сборка карточки товара из нескольких источников — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Карточка товара собирается из нескольких ссылок (amazon / youloveit / mattel / toybytoy): importer тянет источник по одной ссылке, сайт хранит варианты и применяет лучший; админ выбирает источник для имени и описания, прогресс сборки виден как «Собрано N из M».

**Architecture:** Источники лежат в новой таблице `ProductSource` базы сайта (по строке на ссылку: `source`, `url`, `status`, `name`, `description`, `photos`, `fetchedAt`). Сайт вызывает importer'а (`POST /api/sources/collect`, подпись HMAC) **по одной ссылке за запрос**, поэтому каждый шаг короткий, а прогресс «N из M» показывает сама админка, перебирая ссылки. Файлы фото importer грузит в хранилище сам и возвращает публичные URL; сайт создаёт записи `ProductImage` (дедуп по `sha256`, добавление в конец, лимит 12). Переключение источника в форме — обычное сохранение через `PUT /api/products/[id]`, отдельного API выбора нет.

**Tech Stack:** Next.js 16 (App Router, React 19), TypeScript strict, Prisma 6 + SQLite, zod, Vitest, bun; importer — отдельный Next.js-сервис `mini-services/importer` (cheerio, sharp, хранилище файлов).

**Spec:** `docs/superpowers/specs/2026-11-29-multi-source-product-design.md`

## Global Constraints

- Новых зависимостей нет: всё на уже установленных пакетах.
- Пути к репозиторию — только программно: `$repo = 'E:\Project\e-com' + [char]101 + 'rce'`. В коде абсолютных путей нет.
- Коммит после каждой задачи; после последней — страховочный бандл (`git bundle create ... --all` + `git bundle verify`).
- Секреты (`INTERNAL_API_SECRET`, ключи провайдеров) не попадают в логи, ответы и тексты ошибок.
- Prisma `Json` на SQLite не используется: JSON хранится строкой (`photos`).
- Внешние данные валидируются zod (importer) и проверками тела запроса (сайт).
- Ошибка одного источника не срывает сбор: источник получает `status: "error"`, остальные собираются.
- Сбор не трогает характеристики, бренд, цену, коды площадок, `sourceName`, `sourceDescription`, `brandOriginal`.
- Обрезка описания варианта — по границе абзаца (лимит админской формы 2000 символов), имя — 200 символов.
- Команды проверки (из корня репозитория): `bun run test:importer`, `bun run test:importer:integration`, `bun run test:site`, `bun run typecheck`, `bun run lint:all`.

## Review Focus

1. **Ошибка одного источника не срывает сбор** — остальные источники собираются, прогресс идёт, а прежний вариант упавшего источника не стирается. → Task 5.
2. **Повторный сбор того же источника не дублирует фото** и не меняет главное фото и порядок галереи. → Task 5.
3. **Описание длиннее 2000 символов обрезается по границе абзаца**, а не по середине слова. → Task 2 и Task 5.
4. **Ссылка импорта (`sourceUrl`) неудаляема**, участвует в сборе и `refresh` по ней работает как раньше. → Task 4.
5. **Публичный GET товара не раскрывает варианты источников** — их видит только админ. → Task 6.

---

## Структура файлов

**Создаются:**

| Файл | Ответственность |
|---|---|
| `src/lib/product-sources.ts` | Чистые функции сайта: домен → источник, приоритет источников, выбор варианта, обрезка по абзацу |
| `src/lib/product-source-rows.ts` | Работа со строками `ProductSource` в БД сайта (гарантия строки ссылки импорта) |
| `src/app/api/products/[id]/sources/route.ts` | `POST` — добавить ссылку на источник |
| `src/app/api/products/[id]/sources/[sourceId]/route.ts` | `DELETE` — убрать ссылку |
| `src/app/api/products/[id]/sources/assemble/route.ts` | `POST` — собрать один источник и применить лучший вариант |
| `mini-services/importer/src/lib/sources/collect.ts` | Сбор одного источника: текст + фото (файлы уже в хранилище) |
| `mini-services/importer/src/app/api/sources/collect/route.ts` | Подписанный эндпоинт importer'а для сбора |
| `tests/site/product-sources.test.ts` | Контрактные тесты сайта: схема, ссылки, сбор, выдача вариантов |
| `mini-services/importer/tests/unit/sources/collect.test.ts` | Unit-тесты логики сбора |
| `mini-services/importer/tests/integration/collect-api.test.ts` | Контракт эндпоинта importer'а |

**Изменяются:**

| Файл | Что меняется |
|---|---|
| `prisma/schema.prisma` | Модель `ProductSource` + связь `Product.sources` |
| `src/app/api/products/[id]/route.ts` | Выдача вариантов источников админу |
| `src/app/api/products/_shared.ts` | Общая константа `MAX_IMAGES_PER_PRODUCT = 12` (была локальной во внутреннем маршруте) |
| `src/app/api/internal/catalog/products/[id]/images/route.ts` | Использовать общую константу лимита фотографий |
| `src/app/api/products/[id]/translate/route.ts` | Перевод пишет вариант `translation` рядом с полями карточки |
| `src/components/shop/types.ts` | Тип `ProductSourceInfo` и поле `Product.sources` |
| `src/components/shop/admin/product-edit-page.tsx` | Блок «Ссылки на товар», кнопка «Собрать карточку» с прогрессом, переключатели источника у имени и описания; удаление блока toybytoy |
| `mini-services/importer/src/lib/images/index.ts` | `ProcessImagesResult.files` — список загруженных файлов |
| `tests/site/helpers/fake-importer.ts` | Ответ на `POST /api/sources/collect` |
| `tests/site/product-translate.test.ts` | Проверка варианта `translation` |
| `docs/steps/stage-9-enrichment.md` | Раздел о сборке карточки из нескольких источников |

**Удаляются** (функциональность переезжает в общий список источников): `src/app/api/products/[id]/toybytoy/route.ts`, `tests/site/product-toybytoy.test.ts`, `mini-services/importer/src/app/api/toybytoy/route.ts`, `mini-services/importer/tests/integration/toybytoy-api.test.ts`. Парсер `mini-services/importer/src/lib/scrapers/toybytoy.ts` остаётся — его использует сбор.

---

### Task 1: Модель `ProductSource` (схема БД сайта)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_product_source/migration.sql` (создаёт `bun run db:migrate`)
- Test: `tests/site/product-sources.test.ts`

**Interfaces:**
- Produces: модель Prisma `ProductSource` с полями `id, productId, source, url, status, error, name, description, photos, fetchedAt, createdAt, updatedAt` и уникальным ключом `[productId, source, url]`; в `Product` — поле `sources ProductSource[]`.

- [ ] **Step 1: Написать падающий тест**

В `tests/site/product-sources.test.ts`:

```ts
it("вариант translation — одна строка на товар", async () => {
  const id = await createDraftProduct({ sourceUrl: "https://www.amazon.com/dp/B0TBT1" });
  await db.productSource.create({ data: { productId: id, source: "translation", url: "" } });

  await expect(
    db.productSource.create({ data: { productId: id, source: "translation", url: "" } }),
  ).rejects.toThrow();
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `bun run test:site -- product-sources`
Expected: FAIL — `db.productSource` не существует.

- [ ] **Step 3: Добавить модель в схему**

В `prisma/schema.prisma` в модель `Product` добавить строку `sources ProductSource[]`, а ниже `ProductImage` добавить модель:

```prisma
model ProductSource {
  id          Int      @id @default(autoincrement())
  productId   Int
  product     Product  @relation(fields: [productId], references: [id], onDelete: Cascade)
  source      String   // amazon | walmart | target | mattel | youloveit | toybytoy | translation
  url         String   @default("") // ссылка на источник; "" у варианта «translation»
  status      String   @default("pending") // pending | ok | error
  error       String?
  name        String?
  description String?
  photos      String   @default("[]") // JSON: [{ url, sha256, sourceUrl }]
  fetchedAt   DateTime?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@unique([productId, source, url])
  @@index([productId, source])
}
```

- [ ] **Step 4: Применить миграцию и перегенерировать клиент**

Run: `bun run db:generate`, затем `bun run db:migrate --name add_product_source`
Expected: миграция создана и применена, `prisma/migrations/*_add_product_source/migration.sql` на месте.

- [ ] **Step 5: Убедиться, что тест проходит**

Run: `bun run test:site -- product-sources`
Expected: PASS. Затем `bun run typecheck` — Expected: без ошибок.

- [ ] **Step 6: Закоммитить**

```powershell
git add prisma/schema.prisma prisma/migrations tests/site/product-sources.test.ts
git commit -m "feat(site): модель ProductSource для вариантов источников"
```

---

### Task 2: Модуль сайта: домен, приоритет, выбор варианта, обрезка

**Files:**
- Create: `src/lib/product-sources.ts`
- Test: `tests/site/product-sources.test.ts` (дописать в тот же файл)

**Interfaces:**
- Produces:
  ```ts
  export type ProductSourceName =
    | "amazon" | "walmart" | "target" | "mattel" | "youloveit" | "toybytoy" | "translation";
  export const SOURCE_PRIORITY: readonly ProductSourceName[];
  export function detectProductSource(rawUrl: string): ProductSourceName | null;
  export function truncateToParagraphs(text: string, maxLength: number): string;
  export interface ProductSourcePhoto { url: string; sha256: string; sourceUrl: string }
  export interface ProductSourceInfo {
    id: number; source: ProductSourceName; url: string; status: string; error: string | null;
    name: string | null; description: string | null;
    photos: ProductSourcePhoto[]; fetchedAt: string | null;
  }
  export function pickVariant(
    sources: ProductSourceInfo[], field: "name" | "description",
  ): { value: string; source: ProductSourceName; sourceId: number } | null;
  ```
  `SOURCE_PRIORITY` = `["toybytoy", "youloveit", "translation", "mattel", "amazon", "target", "walmart"]`.

- [ ] **Step 1: Написать падающие тесты**

В `tests/site/product-sources.test.ts`, describe «product-sources»:

- «домен определяет источник»: кейсы `https://www.amazon.com/dp/B0TBT1` → `amazon`, `https://shop.mattel.com/products/x` → `mattel`, `https://youloveit.com/dolls/1` → `youloveit`, `https://www.toybytoy.com/doll/x` → `toybytoy`, `https://example.com/x` → `null`.
- «приоритет источников задан явно»: `SOURCE_PRIORITY[0] === "toybytoy"`, индекс `youloveit` < индекс `translation` < индекс `mattel` < индекс `amazon`.
- «pickVariant берёт первый непустой вариант по приоритету»: набор из `amazon` (описание «A») и `toybytoy` (описание «T») → возвращает `{ value: "T", source: "toybytoy" }`; вариант с пустым описанием пропускается.
- «длинное описание обрезается по границе абзаца»: три абзаца по 900 символов, лимит 2000 → результат ≤ 2000 символов и не содержит «\n\n» в последнем абзаце (то есть обрыв между абзацами).

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `bun run test:site -- product-sources`
Expected: FAIL — модуль `@/lib/product-sources` не найден.

- [ ] **Step 3: Реализовать модуль**

`src/lib/product-sources.ts`:

- `detectProductSource`: разбирает URL через `new URL`, сравнивает hostname (без `www.`) со списком доменов `amazon.com`, `walmart.com`, `target.com`, `mattel.com`, `youloveit.com`, `toybytoy.com`; поддомены допускаются (`hostname.endsWith("." + domain)`); при ошибке URL или неизвестном домене — `null`.
- `truncateToParagraphs`: если длина ≤ лимита — вернуть как есть; иначе резать по `\n\n`, набирая абзацы, пока не превышен лимит; последний абзац, не влезающий, отбрасывается; результат `.trim()`.
- `pickVariant`: сортирует копию `sources` по индексу `source` в `SOURCE_PRIORITY` (неизвестный источник — в конец), возвращает первый с непустым значением нужного поля; `null`, если подходящих нет.

- [ ] **Step 4: Убедиться, что тесты проходят**

Run: `bun run test:site -- product-sources`
Expected: PASS.

- [ ] **Step 5: Закоммитить**

```powershell
git add src/lib/product-sources.ts tests/site/product-sources.test.ts
git commit -m "feat(site): домены источников, приоритет и выбор варианта"
```

---

### Task 3: Importer — сбор одного источника

**Files:**
- Create: `mini-services/importer/src/lib/sources/collect.ts`
- Create: `mini-services/importer/src/app/api/sources/collect/route.ts`
- Modify: `mini-services/importer/src/lib/images/index.ts`
- Test: `mini-services/importer/tests/unit/sources/collect.test.ts`
- Test: `mini-services/importer/tests/integration/collect-api.test.ts`

**Interfaces:**
- Consumes: `detectSource` / `normalizeUrl` из `mini-services/importer/src/lib/sources/index.ts`; `getScraper` из `.../scrapers`; `fetchToybytoyArticle` из `.../scrapers/toybytoy`; `processImages` из `.../images`.
- Produces:
  ```ts
  export interface CollectedPhoto { url: string; sha256: string; sourceUrl: string }
  export interface CollectedSource {
    source: string; url: string; status: "ok" | "error";
    name?: string; description?: string; error?: string; photos: CollectedPhoto[];
  }
  export function detectCollectSource(rawUrl: string): "toybytoy" | SourceName | null;
  export async function collectSource(url: string, productId: number): Promise<CollectedSource>;
  ```
  Эндпоинт importer'а: `POST /api/sources/collect`, тело `{ url: string, productId: number }`, ответ `200 { source: CollectedSource }`.

- [ ] **Step 1: Написать падающий unit-тест**

`mini-services/importer/tests/unit/sources/collect.test.ts`:

- «неизвестный домен → status error»: `collectSource("https://example.com/x", 1)` → `{ status: "error" }`, `error` содержит «не поддерживается»; скраперы не вызываются (замокать `getScraper`).
- «toybytoy: заголовок и текст, фото пустые»: замокать `fetchToybytoyArticle` → `{ title: "T", description: "D" }`; результат `{ source: "toybytoy", status: "ok", name: "T", description: "D", photos: [] }`.
- «amazon: имя и описание источника»: замокать `getScraper` → адаптер отдаёт `normalizedItemSchema`-валидный item; результат `status: "ok"`, `name`/`description` из item.
- «ошибка скрапера → status error»: адаптер бросает `ScraperError("страница не найдена")` → `status: "error"`, `error` = «страница не найдена».

- [ ] **Step 2: Убедиться, что тест падает**

Run: `cd mini-services/importer; bun run test:unit -- tests/unit/sources/collect.test.ts`
Expected: FAIL — модуль `../../src/lib/sources/collect` не найден.

- [ ] **Step 3: Реализовать `collect.ts` и расширить `processImages`**

- В `mini-services/importer/src/lib/images/index.ts` добавить в `ProcessImagesResult` поле `files: CollectedPhoto[]` и заполнять его из массива `accepted` (публичный URL через `storage.getPublicImageUrl(\`${sha256}.webp\`)`, `sha256`, `sourceUrl`). Существующий `processImages` не меняет поведение.
- `mini-services/importer/src/lib/sources/collect.ts`:
  - `detectCollectSource`: hostname `toybytoy.com` или `www.toybytoy.com` → `"toybytoy"`; иначе `detectSource(url)` (amazon, walmart, target, mattel, youloveit); при ошибке — `null`.
  - `collectSource(url, productId)`:
    1. `detectCollectSource` → `null` → `{ status: "error", error: "Источник не поддерживается: <host>", photos: [] }`.
    2. Для источников кроме toybytoy — `normalizeUrl(url, source)`; при `ValidationError` → `status: "error"` с его сообщением. Для toybytoy нормализация не применяется: allowlist проверяет сам парсер.
    3. `toybytoy` → `fetchToybytoyArticle(normalized)`; `name = title`, `description = description`, `photos = []`; `InvalidScrapedDataError` → `status: "error"` с его сообщением.
    4. остальные → `getScraper(source).fetch(normalized)`; `name = item.name`, `description = item.description ?? ""`; фото — `processImages(item, productId, { register: async () => ({ productId, created: 0, image: "" }), trackSeen: false })`, в ответ идут `result.files`; `register` — заглушка: файлы грузит importer, а записи галереи заводит сайт.
    5. Любая `ScraperError` / `ImporterError` → `{ status: "error", error: error.message, photos: [] }` (без стектрейса и секретов).
    6. Успех → `{ source, url: normalized, status: "ok", name, description, photos: result.files }`.

- [ ] **Step 4: Убедиться, что unit-тест проходит**

Run: `cd mini-services/importer; bun run test:unit -- tests/unit/sources/collect.test.ts`
Expected: PASS. Затем `cd mini-services/importer; bun run test:unit -- tests/unit/images/index.test.ts` — Expected: PASS (рефакторинга поведения не было).

- [ ] **Step 5: Написать падающий интеграционный тест эндпоинта**

`mini-services/importer/tests/integration/collect-api.test.ts` (паттерн `toybytoy-api.test.ts`, `signedRequest` из `./helpers/signed-request`):

- «без подписи — 401».
- «некорректное тело — 400»: `{ url: 42 }`, `{ url: "https://example.com/x" }` без `productId`.
- «успех — 200 с источником»: замокать `../../src/lib/sources/collect` (`collectSource`) → `{ source: "toybytoy", url: "...", status: "ok", name: "T", description: "D", photos: [] }`; проверить тело ответа и что `collectSource` вызван с переданными `url` и `productId`.

- [ ] **Step 6: Убедиться, что интеграционный тест падает**

Run: `cd mini-services/importer; bun run test:integration -- tests/integration/collect-api.test.ts`
Expected: FAIL — маршрут `../../src/app/api/sources/collect/route` не найден.

- [ ] **Step 7: Реализовать эндпоинт**

`mini-services/importer/src/app/api/sources/collect/route.ts` — по образцу `src/app/api/toybytoy/route.ts`:

- `readSignedBody(request)` → без подписи 401.
- Тело через zod: `{ url: z.string().trim().min(1).max(2048), productId: z.number().int().positive() }` — `.strict()`; невалидно → `ValidationError` → 400.
- `collectSource(url, productId)` → ответ `NextResponse.json({ source }, { headers: { "cache-control": "no-store" } })`; ошибки — через `errorResponse(error)`.

- [ ] **Step 8: Убедиться, что интеграционный тест проходит**

Run: `cd mini-services/importer; bun run test:integration -- tests/integration/collect-api.test.ts`
Expected: PASS.

- [ ] **Step 9: Закоммитить**

```powershell
git add mini-services/importer/src/lib/sources/collect.ts mini-services/importer/src/app/api/sources/collect/route.ts mini-services/importer/src/lib/images/index.ts mini-services/importer/tests/unit/sources/collect.test.ts mini-services/importer/tests/integration/collect-api.test.ts
git commit -m "feat(importer): сбор одного источника по ссылке"
```

---

### Task 4: Сайт — API ссылок на источники

**Files:**
- Create: `src/lib/product-source-rows.ts`
- Create: `src/app/api/products/[id]/sources/route.ts`
- Create: `src/app/api/products/[id]/sources/[sourceId]/route.ts`
- Test: `tests/site/product-sources.test.ts`

**Interfaces:**
- Consumes: `detectProductSource` из `@/lib/product-sources`; `db` из `@/lib/db`; `requireAdmin` из `@/lib/admin-auth`.
- Produces:
  ```ts
  // src/lib/product-source-rows.ts
  export async function ensureImportSourceRow(productId: number): Promise<void>;
  export function isImportSourceRow(row: { source: string; url: string }, product: { sourceUrl: string | null }): boolean;
  ```
  `POST /api/products/[id]/sources` — тело `{ url: string }` → `201 { source: ProductSourceInfo }`.
  `DELETE /api/products/[id]/sources/[sourceId]` → `200 { ok: true }`.

- [ ] **Step 1: Написать падающие тесты**

В `tests/site/product-sources.test.ts`, describe «ссылки на источники»:

- «без админской cookie → 401» (POST и DELETE).
- «неизвестный домен → 400»: тело `{ url: "https://example.com/x" }` → 400, код `VALIDATION_ERROR`.
- «ссылка добавляется → 201»: `https://youloveit.com/dolls/1` → 201, в БД строка `source: "youloveit"`, `status: "pending"`, `fetchedAt: null`.
- «та же ссылка повторно → 409»: второй POST с тем же URL → 409, код `DUPLICATE_SOURCE`.
- «больше 8 ссылок → 400»: предварительно создать 8 строк → POST девятой → 400.
- «ссылка импорта удаляется → 400»: строка с `url === product.sourceUrl` → DELETE → 400, код `FORBIDDEN_SOURCE`.
- «обычная ссылка удаляется → 200»: DELETE → 200, строки в БД нет.
- «несуществующая ссылка → 404».

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `bun run test:site -- product-sources`
Expected: FAIL — маршруты не найдены.

- [ ] **Step 3: Реализовать `src/lib/product-source-rows.ts`**

- `ensureImportSourceRow(productId)`: читает товар; если `sourceUrl` пуст — ничего не делает; иначе определяет источник через `detectProductSource`; если строка `(productId, source, sourceUrl)` уже есть — ничего не меняет; иначе создаёт её (`status: "pending"`, `fetchedAt: null`).
- `isImportSourceRow(row, product)`: `product.sourceUrl !== null && row.url === product.sourceUrl`.

- [ ] **Step 4: Реализовать `POST /api/products/[id]/sources`**

По образцу `src/app/api/products/[id]/toybytoy/route.ts` (admin-защита, `id` — положительное целое, 404 на несуществующий товар):

- Тело: `{ url }`; `url.trim()`, длина ≤ 2048; `detectProductSource(url)` → `null` → 400 `VALIDATION_ERROR` («Источник не поддерживается»).
- Ссылка сохраняется как ввёл админ (обрезанная). Нормализацию (трекинг-параметры, приведение Amazon-ссылки к `/dp/<ASIN>`) делает importer при сборе — на сайте она не дублируется.
- Перед добавлением вызывается `ensureImportSourceRow(productId)`.
- Лимит: если число строк `ProductSource` товара ≥ 8 → 400 («Максимум 8 ссылок»).
- Дубликат `(productId, source, url)` → 409 `DUPLICATE_SOURCE`.
- Создание строки: `{ productId, source, url, status: "pending" }`; ответ `201 { source }` (с `photos: []`).

- [ ] **Step 5: Реализовать `DELETE /api/products/[id]/sources/[sourceId]`**

- Admin-защита, валидация `id` и `sourceId` (положительные целые).
- Строка не найдена → 404; строка — ссылка импорта (`isImportSourceRow`) → 400 `FORBIDDEN_SOURCE` («Ссылку источника импорта удалить нельзя»).
- Иначе `db.productSource.delete` → `200 { ok: true }`.

- [ ] **Step 6: Убедиться, что тесты проходят**

Run: `bun run test:site -- product-sources`
Expected: PASS.

- [ ] **Step 7: Закоммитить**

```powershell
git add src/lib/product-source-rows.ts src/app/api/products/[id]/sources tests/site/product-sources.test.ts
git commit -m "feat(site): API ссылок на источники карточки"
```

---

### Task 5: Сайт — сборка одного источника (assemble)

**Files:**
- Create: `src/app/api/products/[id]/sources/assemble/route.ts`
- Modify: `src/app/api/products/_shared.ts`
- Modify: `src/app/api/internal/catalog/products/[id]/images/route.ts`
- Modify: `tests/site/helpers/fake-importer.ts`
- Test: `tests/site/product-sources.test.ts`

**Interfaces:**
- Consumes: `importerRequest`, `longImporterTimeoutMs` из `@/lib/importer-client`; `importerErrorResponse`, `proxyError`, `readProxyJsonBody` из `@/app/api/importer/_shared`; `pickVariant`, `truncateToParagraphs` из `@/lib/product-sources`; `buildSearchTerms` из `@/lib/translit`.
- Produces: `POST /api/products/[id]/sources/assemble` — тело `{ sourceId: number }` → `200 { source: ProductSourceInfo, applied: { name: string | null; description: string | null }, photos: { added: number; skipped: number } }`.
  В `FakeImporter` — `setCollectResult(body: unknown, options?: { status?: number; delayMs?: number }): void` и обработка `POST /api/sources/collect`.

- [ ] **Step 1: Написать падающие тесты**

В `tests/site/product-sources.test.ts`, describe «сбор источника» (фейковый importer задаёт ответ через `setCollectResult`):

- «сбор сохраняет вариант и применяет лучший текст»: две строки — `amazon` (описание «A») и `toybytoy` (описание «T»); собрать `toybytoy` → в БД у строки `status: "ok"`, `description: "T"`, `fetchedAt` задан; в товаре `description` = «T».
- «ошибка источника не стирает прежний вариант»: у строки заранее `status: "ok"`, `description: "Прежний текст"`; ответ importer'а `{ source: { status: "error", error: "страница не найдена" } }` → строка получает `status: "error"`, `error: "страница не найдена"`, `description` остался «Прежний текст».
- «импортёр недоступен → 502, вариант не тронут»: фейковый importer отвечает 500 → 502 (`IMPORTER_BAD_GATEWAY`), строка в БД не изменилась.
- «повторный сбор не дублирует фото»: у товара уже есть `ProductImage` с `sha256` = «abc»; ответ importer'а содержит фото с тем же `sha256` → `photos.added` = 0, число `ProductImage` не изменилось.
- «фото добавляются в конец, главное фото не меняется»: у товара две фотографии, главная первая; ответ importer'а с новым файлом → новая фотография `sortOrder` = 2, `isMain` = false, `Product.image` не изменился.
- «описание длиннее 2000 обрезается по абзацу»: ответ importer'а — описание из трёх абзацев по 900 символов → в варианте и в товаре описание ≤ 2000 символов и обрыв между абзацами.
- «лимит галереи — 12»: у товара 12 фотографий → новое фото не добавляется, `photos.skipped` = 1.

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `bun run test:site -- product-sources`
Expected: FAIL — маршрут assemble не найден.

- [ ] **Step 3: Научить фейковый importer отвечать на сбор**

В `tests/site/helpers/fake-importer.ts`: поле `collectResult` (по умолчанию `200 { source: { source: "amazon", url: "", status: "ok", name: "", description: "", photos: [] } }`), сеттер `setCollectResult`, ветка в `handle`: `POST /api/sources/collect` → `await delay(this.collectDelayMs)` → ответ.

- [ ] **Step 4: Реализовать `POST /api/products/[id]/sources/assemble`**

Сначала вынести лимит галереи в общее место: в `src/app/api/products/_shared.ts` добавить `export const MAX_IMAGES_PER_PRODUCT = 12;`, в `src/app/api/internal/catalog/products/[id]/images/route.ts` удалить локальную константу и импортировать общую (путь `../../../_shared`). Иначе лимит в двух местах разъедется.

По образцу `src/app/api/products/[id]/toybytoy/route.ts` (в этом маршруте локально описать интерфейс ответа importer'а — зеркало `CollectedSource` из Task 3, сервисы не делят типы):

1. Admin-защита; `id` — положительное целое; товар существует (404), иначе 404 `NOT_FOUND`.
2. Тело `{ sourceId }` — положительное целое; строка `ProductSource` товара существует, иначе 404.
3. `importerRequest<{ source: CollectedSource }>("POST", "/api/sources/collect", { url: row.url, productId }, { timeoutMs: longImporterTimeoutMs() })`; ошибка importer'а → `importerErrorResponse(error)` (502), строка не меняется.
4. Если `source.status === "error"`: обновить строку `{ status: "error", error: source.error ?? "Источник недоступен" }` (остальные поля не трогать) → ответ `200` с текущей строкой и счётчиками фото `0`.
5. Если `source.status === "ok"`:
   - `name`: `source.name?.slice(0, 200) ?? null`; `description`: `truncateToParagraphs(source.description ?? "", 2000)`;
   - `photos`: `source.photos ?? []` (JSON-массив `{ url, sha256, sourceUrl }`);
   - обновить строку `{ status: "ok", error: null, name, description, photos: JSON.stringify(photos), fetchedAt: new Date() }`.
   - Фото в галерею: взять существующие `ProductImage` товара (`sha256`, `sortOrder`); для каждого файла из ответа, если `sha256` ещё нет и число фотографий < `MAX_IMAGES_PER_PRODUCT` (из `@/app/api/products/_shared`), создать запись `{ url, sha256, sourceUrl, sortOrder: <следующий>, isMain: false }`; главное фото и `Product.image` не трогать; посчитать `added` и `skipped`.
   - Применить лучший вариант: перечитать все строки `ProductSource` товара, `pickVariant(rows, "name")` и `pickVariant(rows, "description")`; если значения есть — `db.product.update({ name, description, searchTerms: buildSearchTerms({ name, sourceName: product.sourceName, brand: product.brand, brandOriginal: product.brandOriginal, character, productLine }) })` (характеристики берём из текущего `product.specs` через `normalizeProductSpecs`).
6. Ответ `200 { source: row, applied: { name, description }, photos: { added, skipped } }`.

- [ ] **Step 5: Убедиться, что тесты проходят**

Run: `bun run test:site -- product-sources`
Expected: PASS.

- [ ] **Step 6: Закоммитить**

```powershell
git add src/app/api/products/[id]/sources/assemble/route.ts tests/site/helpers/fake-importer.ts tests/site/product-sources.test.ts
git commit -m "feat(site): сбор одного источника и применение лучшего варианта"
```

---

### Task 6: Выдача вариантов в GET товара (только админу)

**Files:**
- Modify: `src/app/api/products/[id]/route.ts`
- Modify: `src/components/shop/types.ts`
- Test: `tests/site/product-sources.test.ts`

**Interfaces:**
- Produces: `Product.sources?: ProductSourceInfo[]` (тип из `@/lib/product-sources`); в `GET /api/products/[id]` поле `sources` присутствует **только** для админского запроса.

- [ ] **Step 1: Написать падающие тесты**

- «админ видит варианты источников»: создать товар со строкой `ProductSource` → `GET /api/products/[id]?includeDrafts=1` с админской cookie → в ответе `sources` массив из этой строки (`source`, `url`, `status`, `name`, `description`, `photos` как массив).
- «публичный GET не раскрывает варианты»: без админской cookie → в ответе нет ключа `sources`.

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `bun run test:site -- product-sources`
Expected: FAIL — в ответе нет `sources`.

- [ ] **Step 3: Реализовать выдачу**

- `src/app/api/products/[id]/route.ts`: в `PRODUCT_INCLUDE` добавить `sources: { orderBy: { id: "asc" } }`; перед ответом — если запрос не админский (`isAdminRequest(request)`), удалить ключ `sources` из объекта; строки привести к `ProductSourceInfo` (`photos` распарсить из JSON-строки, битый JSON → `[]`).
- `src/components/shop/types.ts`: импортировать тип `ProductSourceInfo` из `@/lib/product-sources` и добавить в `Product` поле `sources?: ProductSourceInfo[]`.

- [ ] **Step 4: Убедиться, что тесты проходят**

Run: `bun run test:site -- product-sources`
Expected: PASS. Затем `bun run test:site` целиком — Expected: PASS ( публичный контракт товара не изменился).

- [ ] **Step 5: Закоммитить**

```powershell
git add src/app/api/products/[id]/route.ts src/components/shop/types.ts tests/site/product-sources.test.ts
git commit -m "feat(site): варианты источников в ответе карточки"
```

---

### Task 7: Перевод сохраняется как вариант `translation`

**Files:**
- Modify: `src/app/api/products/[id]/translate/route.ts`
- Test: `tests/site/product-translate.test.ts`

**Interfaces:**
- Produces: после успешного перевода в БД есть строка `ProductSource` `{ productId, source: "translation", url: "", status: "ok", name: nameRu, description: descriptionRu, photos: "[]", fetchedAt: <дата> }`.

- [ ] **Step 1: Написать падающий тест**

В `tests/site/product-translate.test.ts`:

- «перевод сохраняется как вариант translation»: фейковый importer отдаёт перевод (`nameRu`, `descriptionRu`); после `POST /api/products/[id]/translate` → в БД строка `source: "translation"`, `url: ""`, `name` = `nameRu`, `description` = `descriptionRu`.
- «без перевода вариант не меняется»: importer отвечает `{ translated: false }` → строки `translation` в БД нет.

- [ ] **Step 2: Убедиться, что тест падает**

Run: `bun run test:site -- product-translate`
Expected: FAIL — варианта `translation` в БД нет.

- [ ] **Step 3: Реализовать запись варианта**

В `src/app/api/products/[id]/translate/route.ts` после успешного `db.product.update` (внутри той же ветки, где `body.translated === true`) добавить upsert:

```ts
await db.productSource.upsert({
  where: { productId_source_url: { productId, source: "translation", url: "" } },
  create: { productId, source: "translation", url: "", status: "ok", name: ..., description: ..., photos: "[]", fetchedAt: new Date() },
  update: { status: "ok", error: null, name: ..., description: ..., fetchedAt: new Date() },
});
```

Значения `name`/`description` — те же, что попали в карточку (`body.nameRu ?? product.name`, `body.descriptionRu ?? product.description`). Имя ключа уникальности — из схемы Prisma: `productId_source_url`.

- [ ] **Step 4: Убедиться, что тест проходит**

Run: `bun run test:site -- product-translate`
Expected: PASS.

- [ ] **Step 5: Закоммитить**

```powershell
git add src/app/api/products/[id]/translate/route.ts tests/site/product-translate.test.ts
git commit -m "feat(site): перевод сохраняется как вариант источника"
```

---

### Task 8: Админка — список ссылок, «Собрать карточку» (N из M), переключатели полей

**Files:**
- Modify: `src/components/shop/admin/product-edit-page.tsx`
- Delete: `src/app/api/products/[id]/toybytoy/route.ts`, `tests/site/product-toybytoy.test.ts`, `mini-services/importer/src/app/api/toybytoy/route.ts`, `mini-services/importer/tests/integration/toybytoy-api.test.ts`

**Interfaces:**
- Consumes: `GET /api/products/[id]?includeDrafts=1` (Task 6), `POST /api/products/[id]/sources` (Task 4), `DELETE /api/products/[id]/sources/[sourceId]` (Task 4), `POST /api/products/[id]/sources/assemble` (Task 5).
- Produces: в карточке товара блок «Ссылки на товар» и кнопка «Собрать карточку».

**Замечание:** тестов React-компонентов в проекте нет (проект `site` в Vitest покрывает только API), поэтому UI проверяется `typecheck` + `lint` + живым прогоном (Task 9). Логика выбора варианта уже покрыта unit-тестами Task 2.

- [ ] **Step 1: Добавить состояние и загрузку вариантов**

В `src/components/shop/admin/product-edit-page.tsx`:

- Состояние: `sources: ProductSourceInfo[]`, `newSourceUrl: string`, `addingSource: boolean`, `collecting: boolean`, `collectProgress: { done: number; total: number } | null`, `removingSourceId: number | null`.
- В `applyProduct(data)` — `setSources(data.sources ?? [])`.
- Удалить состояние `toybytoyUrl` / `takingToybytoy` и обработчик `handleTakeToybytoy`.

- [ ] **Step 2: Реализовать добавление и удаление ссылки**

- «Добавить»: `POST /api/products/[id]/sources` с `{ url: newSourceUrl.trim() }`; при 400 показать текст ошибки админу (`toast`), при успехе — очистить поле и перезагрузить карточку (`loadProduct()`).
- «Убрать»: `DELETE /api/products/[id]/sources/${source.id}`; ошибку показать тостом; успех — `loadProduct()`. Для строки ссылки импорта кнопки «Убрать» нет.

- [ ] **Step 3: Реализовать «Собрать карточку» с прогрессом**

```ts
const handleCollect = async () => {
  if (collecting || sources.length === 0) return;
  setCollecting(true);
  setCollectProgress({ done: 0, total: sources.length });
  try {
    for (const [index, source] of sources.entries()) {
      const response = await fetch(`/api/products/${editId}/sources/assemble`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sourceId: source.id }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast({ title: `Источник ${source.source}: сбор не удался`, description: body?.error?.message ?? "Неизвестная ошибка" });
      }
      setCollectProgress({ done: index + 1, total: sources.length });
    }
    await loadProduct().catch(() => {});
  } finally {
    setCollecting(false);
    setCollectProgress(null);
  }
};
```

Пока `collecting` — кнопка «Собрать карточку» заблокирована, под ней текст «Собрано N из M».

- [ ] **Step 4: Переключатели источника у имени и описания**

- Под полем «Название» (`id="pe-name"`) и «Описание» (`id="pe-description"`) — `Select` «Источник:». Варианты: строки `sources`, у которых нужное поле непустое; подпись — `${source} · ${url}` (последние 40 символов URL); текущий вариант — по `pickVariant(sources, field)`; значение, совпадающее с текстом поля, помечается «сейчас в карточке».
- `onValueChange` → подставить значение варианта в поле (`set("name", value)` / `set("description", value)`) и пометить форму изменённой (`setDirty(true)`) — правка уходит в карточку обычным «Сохранить».
- Если вариантов нет — `Select` не показывать.

- [ ] **Step 5: Убрать старый блок toybytoy и удалить его маршруты**

- В JSX удалить блок «Ссылка на статью toybytoy» с кнопкой «Взять описание» (вместе с `inert={takingToybytoy}` — `inert` больше не нужен, оставить только `disabled` у полей на время сбора).
- Удалить файлы `src/app/api/products/[id]/toybytoy/route.ts`, `tests/site/product-toybytoy.test.ts`, `mini-services/importer/src/app/api/toybytoy/route.ts`, `mini-services/importer/tests/integration/toybytoy-api.test.ts`.
- Убедиться, что на `fetchToybytoyArticle` остались только ссылки из `mini-services/importer/src/lib/sources/collect.ts`.

- [ ] **Step 6: Проверить типы и линт**

Run: `bun run typecheck`, затем `bun run lint:all`
Expected: без ошибок и предупреждений.

- [ ] **Step 7: Прогнать тесты**

Run: `bun run test:site`, `bun run test:importer`, `bun run test:importer:integration`
Expected: PASS (удалённые тесты больше не запускаются).

- [ ] **Step 8: Закоммитить**

```powershell
git add -A
git commit -m "feat(site): список ссылок, сбор карточки с прогрессом и выбор источника полей"
```

---

### Task 9: Документация и живой прогон

**Files:**
- Modify: `docs/steps/stage-9-enrichment.md`
- Modify (вне git): `.superpowers/sdd/2026-11-29-multi-source-product/progress.md`

- [ ] **Step 1: Описать фичу в документации этапа**

В `docs/steps/stage-9-enrichment.md` добавить раздел «Сборка карточки из нескольких источников»: таблица новых API (`POST/DELETE /api/products/[id]/sources`, `POST /api/products/[id]/sources/assemble`, `POST /api/sources/collect` importer'а), порядок приоритетов источников, правила фото (дедуп по `sha256`, добавление в конец, лимит 12), правило обрезки описания по абзацу, примечание про вариант `translation`.

- [ ] **Step 2: Поднять стенд**

Run (сайт): `cd $repo; bun run dev` — порт 3000.
Run (importer): `cd $repo/mini-services/importer; bun run dev` — порт 3001.

- [ ] **Step 3: Живой прогон на карточке 17**

1. Добавить в карточку ссылки `https://www.toybytoy.com/doll/Barbie-Atelier-2`, ссылку youloveit и ссылку mattel; ссылка импорта amazon остаётся read-only.
2. Нажать «Собрать карточку» → убедиться, что прогресс идёт «Собрано N из M» и по итогу виден список источников со статусами.
3. Переключить источник описания на toybytoy → сохранить → проверить, что описание на витрине соответствует статье.
4. Проверить, что фото из источников добавлены в галерею, главное фото не сменилось само по себе.
5. Проверить, что упавший источник (заведомо неверная ссылка mattel) не помешал сбор остальных и показал ошибку в списке.

- [ ] **Step 4: Обновить ledger и закоммитить документацию**

Ledger: `.superpowers/sdd/2026-11-29-multi-source-product/progress.md` — что сделано, результаты проверок, вердикт ревью.

```powershell
git add docs/steps/stage-9-enrichment.md
git commit -m "docs: сборка карточки из нескольких источников"
```

- [ ] **Step 5: Страховочный бандл**

```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$bundle = 'E:\Project\e-com' + [char]101 + 'rce-backup-' + $stamp + '.bundle'
git -C $repo bundle create $bundle --all
git -C $repo bundle verify $bundle
```

Ожидается: `The bundle records a complete history.`
