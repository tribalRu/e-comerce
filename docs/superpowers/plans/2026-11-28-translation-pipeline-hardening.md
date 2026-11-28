# Translation Pipeline Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Перевод больше не теряет характеристики, значения вне справочника видны админу, цепочка переводчиков переживает 429, а EN→RU-алиасы правятся из браузера.

**Architecture:** Всё в одном сервисе — importer'е. Справочник значений остаётся на сайте (`SpecOption`), importer читает его через подписанный `GET /api/internal/catalog/spec-options`. Новых сущностей на сайте нет: ручные алиасы живут в БД importer'а (`SpecAlias`), а админка сайта редактирует их через прокси `/api/importer/spec-aliases`.

**Tech Stack:** Next.js 16 (App Router), TypeScript strict, Prisma 6 + SQLite, zod, pino, Vitest, bun.

**Spec:** `docs/superpowers/specs/2026-11-27-translation-pipeline-hardening-design.md`

## Global Constraints

- Importer не пишет в БД каталога напрямую — только подписанный HMAC API сайта (`INTERNAL_API_SECRET`).
- Браузер не ходит в importer напрямую: админка → сайт (`/api/importer/*`, админская cookie + проверка Origin) → importer (HMAC).
- Контракт `POST /api/translate` не меняется: `200 {translated:false, reason}` | `200 {translated:true, ...}`.
- Перевод — мягкая стадия: сбой не ломает импорт, товар остаётся черновиком с EN-данными.
- Цена и публикация — только вручную; importer не трогает `price`.
- zod для внешних данных, типизированные ошибки, pino без секретов, секреты — только в `.env`.
- Правки не меняют модели сайта (`Category`, `Collection`, `Cart`, `Order`, `SpecOption`).
- Комментарии и тексты UI — по-русски; идентификаторы — по-английски.
- Каждая задача — отдельный коммит; проверка после каждой: `bun run test:importer`, `bun run test:importer:integration`, `bun run test:site`, `bun run typecheck`, `bun run lint:all`.

## Review Focus

Каждый пункт закрыт тестом в указанной задаче.

1. Модель не вернула характеристику, которую сопоставил словарь → значение всё равно попадает в `Product.specs` (Task 1, тест «словарные значения сохраняются»).
2. Значение вне справочника → помечается `[ПРОВЕРИТЬ]`, попадает в `warnings`, **и вместе с маркером укладывается в лимит поля сайта** (Task 1, тест «маркер учитывается в лимите»).
3. Все облачные модели вернули 429 → запрос доходит до локальной модели и укладывается в 180 с прокси сайта; локальный сервер не запущен → мягкий пропуск, не 500 (Task 2, тесты «429 → следующая модель», «сервер недоступен → ProviderNotConfiguredError», «бюджет исчерпан»).
4. Админ добавил алиас → следующий перевод его использует, а не берёт старый результат из кэша (Task 3, тест «алиас меняет ключ кэша»).
5. `ruValue` алиаса отсутствует в справочнике сайта → алиас не создаётся; сайт недоступен → тоже не создаётся (Task 3, тесты «ruValue не из справочника → 400», «словарь недоступен → 503»).

## Решения, добавленные после ревью дизайна

Ревьюер задал 7 вопросов — ответы зафиксированы здесь, чтобы не переоткрывать их в коде.

| Вопрос | Решение |
|---|---|
| Маркер `[ПРОВЕРИТЬ]` и лимиты полей сайта | Маркер входит в лимит: базовое значение обрезается так, чтобы `значение + " [ПРОВЕРИТЬ]"` укладывалось в лимит поля (`maxLengths` в `translate/index.ts` совпадает с лимитами сайта). Сайд не меняется. |
| Сбой кэша после правки словаря/алиасов | В ключ кэша (`translationHash`) входит отпечаток содержимого словаря и алиасов (sha256 от отсортированных строк). Правка → новый ключ → перевод повторяется. |
| Бюджет времени | `TRANSLATE_TIMEOUT_MS` — на одну HTTP-попытку; `TRANSLATE_TOTAL_TIMEOUT_MS` (по умолчанию 150000) — на всю цепочку, она меньше прокси сайта (180000). Попытка получает `min(TRANSLATE_TIMEOUT_MS, остаток бюджета)`. |
| Где видны ошибки провайдеров | В логе importer'а (provider + модель + статус) и в сообщении `ScraperError`. HTTP-ответ importer'а и админка остаются generic — контракт не меняется, детали провайдера наружу не утекают. |
| Откуда importer знает список полей | Из строк справочника (`items`): поле допустимо, если у него есть хоть одно значение. Расширять внутренний API сайта не нужно. Поле без значений в справочнике — алиас не создать (крайний случай, приемлемо). |
| Мультиполя (`theme`, `ageGroups`, `occasion`) | Алиасы и проверка — только для скалярных полей. `mapSpecs` массивы и сегодня не обрабатывает; чинить это — отдельная задача, не здесь. |
| Таймаут при создании алиаса | Словарь для валидации берётся свежим и коротким запросом (4000 мс, 1 попытка) — ответ укладывается в 5 с прокси сайта; сайт недоступен → 503, запись не создаётся. |

## Структура файлов

```
Изменяются:
  mini-services/importer/src/lib/translate/index.ts        оркестратор: слияние, проверка, отпечатки, бюджет
  mini-services/importer/src/lib/translate/template.ts     TEMPLATE_VERSION 1 → 2
  mini-services/importer/src/lib/translate/providers.ts    список моделей, локальный провайдер, дедлайн
  mini-services/importer/src/lib/spec-map.ts               экспорт normalize, приоритет алиасов из БД
  mini-services/importer/src/lib/env.ts                    новые переменные перевода
  mini-services/importer/prisma/schema.prisma             модель SpecAlias
  mini-services/importer/.env.example                     шаблон новых переменных
  mini-services/importer/tests/helpers/mock-server.ts      последовательные ответы по одному пути
  mini-services/importer/tests/unit/translate-orchestrator.test.ts   обновление моков
  mini-services/importer/tests/unit/translate-providers.test.ts     тесты устойчивости
  src/lib/importer-client.ts                               поддержка PUT/DELETE
  src/components/shop/admin/admin-panel.tsx                вкладка «Словарь»
  tests/site/helpers/fake-importer.ts                      маршруты алиасов

Создаются:
  mini-services/importer/src/app/api/spec-aliases/route.ts        GET, POST
  mini-services/importer/src/app/api/spec-aliases/[id]/route.ts   PUT, DELETE
  mini-services/importer/tests/unit/translate-specs.test.ts       чистые функции сборки характеристик
  mini-services/importer/tests/unit/spec-aliases.test.ts          приоритет алиасов
  mini-services/importer/tests/integration/spec-aliases-api.test.ts CRUD API importer'а
  src/app/api/importer/spec-aliases/route.ts                      прокси GET, POST
  src/app/api/importer/spec-aliases/[id]/route.ts                 прокси PUT, DELETE
  src/components/shop/admin/spec-aliases-tab.tsx                  UI словаря
  tests/site/importer-spec-aliases-proxy.test.ts                  контракт прокси
  mini-services/importer/prisma/migrations/<ts>_spec_aliases/migration.sql (генерируется Prisma)
```

---

### Task 1: Характеристики не теряются, значения вне справочника видны

**Files:**
- Modify: `mini-services/importer/src/lib/translate/index.ts` (`validateSpecsOutput`, `translationHash`, `loadDictionary`)
- Modify: `mini-services/importer/src/lib/translate/template.ts` (`TEMPLATE_VERSION = 2`)
- Modify: `mini-services/importer/src/lib/spec-map.ts` (экспорт `normalize`)
- Test: `mini-services/importer/tests/unit/translate-specs.test.ts`
- Test: `mini-services/importer/tests/unit/translate-orchestrator.test.ts`

**Interfaces:**
- Consumes: `mapSpecs()` из `spec-map.ts` (`mapped`/`unmatched`), `getSpecOptions()` из `siteApi.ts`.
- Produces: экспорт `validateSpecsOutput(parsed, mapped, dictionary)` → `{ specs, warnings }`; `translationHash` учитывает отпечаток словаря.

**Что делаем (решения, не код):**

1. `validateSpecsOutput` становится экспортом и меняет сигнатуру: `(parsed, mapped, dictionary)` вместо `(parsed, unmatched)`.
2. Сборка: строковые значения модели обрезаются по `maxLengths` (карта уже есть в файле), числа/булевы переносятся как есть, массивы отбрасываются (как сейчас).
3. Слияние: `{ ...значенияМодели, ...mapped }` — словарное значение приоритетно; расхождение с ответом модели пишется в `logger.debug`.
4. Проверка: значение поля есть в справочнике (тот же `field`, нормализованное сравнение через `normalize` из `spec-map.ts`) → остаётся как есть. Нет → к значению добавляется `" [ПРОВЕРИТЬ]"`, база обрезается так, чтобы общая длина ≤ лимита поля, в `warnings` идёт `${field}: «${значение}» — нет в справочнике, проверьте`.
5. `dictionary === null` (сайт недоступен) → проверка пропускается: значения сохраняются без маркера, перевод не ломается.
6. Мёртвый цикл `for (const field of Object.keys(unmatched))` (index.ts:305-307) удаляется.
7. Кэш словаря importer'а (`dictionaryCache` + `loadDictionary`) удаляется: справочник берётся свежим на каждый перевод, иначе правка админа не видна часами. Ограничение известно: одна локальная HTTP-запроса на товар — при большом потоке нужен кэш с TTL.
8. `translationHash` получает отпечаток словаря: sha256 от отсортированных строк `field\0value\0parentField\0parentValue` → 16 hex-символов. Правка справочника → новый ключ → перевод повторяется.
9. `TEMPLATE_VERSION` 1 → 2 — старые записи кэша перестают использоваться.

- [ ] **Step 1: Написать падающие тесты чистых функций** — `tests/unit/translate-specs.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { validateSpecsOutput, REVIEW_MARKER } from "../../src/lib/translate";
import type { SpecOptionRow } from "../../src/lib/siteApi";

const row = (field: string, value: string): SpecOptionRow => ({
  id: 1, field, value, parentField: "", parentValue: "", sort: 0,
});
const dictionary = [row("dollType", "Кукла моды"), row("material", "Пластик"), row("hairColor", "Блонд")];
```

Тесты и точные ожидания:
- «словарные значения сохраняются, даже если модель их не вернула»: `validateSpecsOutput({ specs: {} }, { dollType: "Кукла моды" }, dictionary)` → `specs.dollType === "Кукла моды"`, `warnings` пуст.
- «значение модели не переопределяет словарное»: `mapped = { material: "Пластик" }`, `parsed.specs = { material: "Пластичный материал" }` → `specs.material === "Пластик"`.
- «значение вне справочника помечается и попадает в warnings»: `parsed.specs = { articulation: "5 точек" }` → `specs.articulation === "5 точек [ПРОВЕРИТЬ]"`, `warnings === ['articulation: «5 точек» — нет в справочнике, проверьте']`.
- «значение из справочника остаётся без маркера»: `parsed.specs = { hairColor: "Блонд" }` → `specs.hairColor === "Блонд"`, `warnings` пуст.
- «маркер учитывается в лимите поля»: `parsed.specs = { series: "Очень длинное название серии" }` → `specs.series.length <= 80` и `specs.series.endsWith(REVIEW_MARKER)`.
- «поле, которого нет в справочнике, помечается»: `parsed.specs = { series: "Dreamtop" }` → значение с маркером + warning.
- «недоступный словарь не ломает перевод»: `dictionary = null` → значения сохраняются как есть, `warnings` пуст, маркера нет.
- «числа и булевы переносятся как есть»: `parsed.specs = { pieces: 5, collectible: true }` → значения без маркера, `warnings` пуст.

- [ ] **Step 2: Прогнать тесты — должны упасть** (`validateSpecsOutput` ещё не экспорт, сигнатура старая):

```
bun run test:importer -- translate-specs
```
Ожидание: FAIL — ошибка импорта/несовпадение сигнатуры.

- [ ] **Step 3: Реализовать** в `translate/index.ts`: экспорт `REVIEW_MARKER = "[ПРОВЕРИТЬ]"` и новая `validateSpecsOutput` по пунктам 1-6; в `spec-map.ts` экспортировать `normalize` под именем `normalizeSpecValue`; удалить `dictionaryCache`/`loadDictionary` (пункт 7), заменив вызов на прямой `getSpecOptions()` в try/catch с `null` при ошибке; в `translationHash` добавить отпечаток словаря (пункт 8); в `template.ts` поднять `TEMPLATE_VERSION` до 2.

- [ ] **Step 4: Прогнать тесты — должны пройти**:

```
bun run test:importer
```
Ожидание: PASS, включая новый файл.

- [ ] **Step 5: Добавить оркестраторные тесты** в `translate-orchestrator.test.ts`:
  - «в ответе модели характеристики дополняются словарными значениями»: `translateProduct(input, { dictionary })`, где `input.specs = { dollType: "Fashion Doll", material: "Plastic" }`, а провайдер возвращает `specs: {}` → `result.specs.dollType === "Кукла моды"`, `result.specs.material === "Пластик"`.
  - «изменение справочника меняет ключ кэша — перевод повторяется»: два вызова с разными `dictionary` → провайдер вызван дважды.
  - Обновить мок `db` (добавить `specAlias: { findMany }` — понадобится в Task 3) и мок `getSpecOptions` → возвращать `{ items, fields }` не нужно: Task 1 не расширяет API сайта, мок остаётся `getSpecOptions`.
  - `translateProduct` получает `options.dictionary?: SpecOptionRow[] | null` — типы обновить.

- [ ] **Step 6: Прогнать всё** и закоммитить:

```
bun run test:importer && bun run test:site && bun run typecheck && bun run lint:all
git add mini-services/importer/src/lib/translate mini-services/importer/src/lib/spec-map.ts mini-services/importer/tests/unit
git commit -m "fix(translate): merge dictionary-mapped specs and verify values against the dictionary"
```

---

### Task 2: Цепочка переводчиков переживает 429

**Files:**
- Modify: `mini-services/importer/src/lib/translate/providers.ts`
- Modify: `mini-services/importer/src/lib/translate/index.ts` (`runLlm` — дедлайн)
- Modify: `mini-services/importer/src/lib/env.ts`
- Modify: `mini-services/importer/.env.example`
- Modify: `mini-services/importer/tests/helpers/mock-server.ts`
- Test: `mini-services/importer/tests/unit/translate-providers.test.ts`

**Interfaces:**
- Consumes: `env.TRANSLATE_*`.
- Produces: `TranslationProvider.complete(system, user, options?: { deadline?: number })`; новый провайдер `openai-compat-local`; `parseModels(value?: string): string[]`.

**Что делаем:**

1. `TRANSLATE_MODEL` допускает список через запятую: `model-a,model-b`. Провайдер перебирает модели по порядку; ошибка попытки (HTTP ≠ 2xx, сетевая ошибка, таймаут, невалидный JSON) → следующая модель; все исчерпаны → `ScraperError` со сводкой по моделям.
2. Новый провайдер `openai-compat-local` с `TRANSLATE_LOCAL_BASE_URL`, `TRANSLATE_LOCAL_MODEL` (тоже может быть списком), `TRANSLATE_LOCAL_API_KEY` (необязателен). Ошибка соединения (сервер не запущен) → `ProviderNotConfiguredError` (мягкий пропуск цепочки). HTTP-ошибка (404 «модель не найдена», 5xx) → `ScraperError` (настоящая ошибка).
3. Бюджет: `runLlm` считает `deadline = Date.now() + env.TRANSLATE_TOTAL_TIMEOUT_MS` и передаёт провайдеру; попытка живёт `min(env.TRANSLATE_TIMEOUT_MS, deadline − Date.now())`; остаток ≤ 0 → `ScraperError("бюджет времени исчерпан")`, следующий провайдер тоже не запускается.
4. Новые переменные env: `TRANSLATE_LOCAL_BASE_URL`, `TRANSLATE_LOCAL_API_KEY`, `TRANSLATE_LOCAL_MODEL` (строки, опциональны) и `TRANSLATE_TOTAL_TIMEOUT_MS` (число 1..600000, по умолчанию 150000).
5. `MockServer.respond(path, route)` принимает и массив маршрутов: ответы выдаются по порядку, последний повторяется — нужно для теста «429 → следующая модель».

- [ ] **Step 1: Написать падающие тесты** в `translate-providers.test.ts`:
  - «429 на первой модели → используется вторая модель»: мок-сервер отвечает `[429, 200]`, `TRANSLATE_MODEL = "model-a,model-b"`, 200-ответ содержит `{"nameRu":"Кукла"}` → `complete()` возвращает `{"nameRu":"Кукла"}`, сервер получил 2 запроса, тело второго содержит `"model":"model-b"`.
  - «все модели исчерпаны → ScraperError»: сервер всегда 500, две модели → `rejects.toBeInstanceOf(ScraperError)`, в сообщении есть обе модели.
  - «одна модель работает как раньше»: `TRANSLATE_MODEL = "test-model"` → 1 запрос.
  - «openai-compat-local без TRANSLATE_LOCAL_BASE_URL не настроен»: `isConfigured() === false`.
  - «недоступный локальный сервер → ProviderNotConfiguredError»: `TRANSLATE_LOCAL_BASE_URL = "http://127.0.0.1:41998"` → `rejects.toBeInstanceOf(ProviderNotConfiguredError)`.
  - «локальный сервер ответил 500 → ScraperError»: сервер 500 → `rejects.toBeInstanceOf(ScraperError)`.
  - «цепочка openai-compat → openai-compat-local»: `TRANSLATE_PROVIDER_CHAIN = "openai-compat,openai-compat-local"` → `translationChain().map(p => p.name)` содержит оба в этом порядке.
  - «бюджет исчерпан → запрос не отправляется»: `complete("s", "u", { deadline: Date.now() - 1 })` → `ScraperError`, у сервера 0 запросов.
  - В мок `env` добавить `TRANSLATE_LOCAL_BASE_URL`, `TRANSLATE_LOCAL_API_KEY`, `TRANSLATE_LOCAL_MODEL`, `TRANSLATE_TOTAL_TIMEOUT_MS`.

- [ ] **Step 2: Прогнать — должны упасть**: `bun run test:importer -- translate-providers`.

- [ ] **Step 3: Реализовать** пункты 1-5 в `providers.ts`, `env.ts`, `index.ts` (`runLlm`), `.env.example`; в `.env.example` описать новые переменные и смысл `TRANSLATE_TOTAL_TIMEOUT_MS` (< таймаута прокси сайта).

- [ ] **Step 4: Прогнать — должны пройти**: `bun run test:importer`.

- [ ] **Step 5: Проверить цепочку целиком и закоммитить**:

```
bun run test:importer && bun run test:site && bun run typecheck && bun run lint:all
git add mini-services/importer/src/lib/translate mini-services/importer/src/lib/env.ts mini-services/importer/.env.example mini-services/importer/tests
git commit -m "feat(translate): model list per endpoint, local provider and total deadline"
```

---

### Task 3: Ручной словарь EN→RU в БД importer'а

**Files:**
- Modify: `mini-services/importer/prisma/schema.prisma` + новая миграция
- Modify: `mini-services/importer/src/lib/spec-map.ts`
- Modify: `mini-services/importer/src/lib/translate/index.ts`
- Create: `mini-services/importer/src/app/api/spec-aliases/route.ts`
- Create: `mini-services/importer/src/app/api/spec-aliases/[id]/route.ts`
- Test: `mini-services/importer/tests/unit/spec-aliases.test.ts`
- Test: `mini-services/importer/tests/integration/spec-aliases-api.test.ts`

**Interfaces:**
- Produces: модель `SpecAlias { id, field, enValue, ruValue, createdAt, updatedAt }`, `@@unique([field, enValue])`.
- Produces: `loadSpecAliases(rows)` / `resetSpecAliases()` в `spec-map.ts`; алиас имеет приоритет над встроенным `ALIAS_TO_RU`.
- Produces: API importer'а `GET/POST /api/spec-aliases`, `PUT/DELETE /api/spec-aliases/[id]` (только по HMAC).

**Что делаем:**

1. Схема + миграция: `bun run db:migrate --name spec_aliases` в `mini-services/importer` (Prisma сгенерирует SQL; проверить, что в нём `CREATE TABLE "SpecAlias"` и уникальный индекс по `field, enValue`), затем `bun run db:generate`.
2. Приоритет в `mapSpecValue`: (1) алиас из БД — точное совпадение поля и EN-значения, принимается только если `ruValue` есть в справочнике **этого поля** (иначе игнорируется, `logger.debug`); (2) значение уже есть в справочнике; (3) встроенный алиас; (4) `null` → уходит в LLM.
3. Оркестратор перед `mapSpecs` читает `db.specAlias.findMany()`; ошибка БД → `logger.warn` и работа без алиасов (мягко). Отпечаток алиасов (sha256 от отсортированных `field\0enValue\0ruValue`) входит в ключ кэша → новая правка = новый перевод.
4. API importer'а:
   - `GET /api/spec-aliases` → `{ items: [{ id, field, enValue, ruValue, createdAt, updatedAt }] }`.
   - `POST` → тело `{ field, enValue, ruValue }`; zod: строки 1..80 (`ruValue` до 120). Валидация: `field` есть среди полей справочника; `ruValue` есть среди значений этого поля (нормализованное сравнение). Ошибка → `ValidationError` 400 с понятным текстом. Дубль `(field, enValue)` → `ConflictError` 409. Успех → 201 `{ item }`.
   - `PUT /api/spec-aliases/[id]` → `{ enValue?, ruValue? }` (хотя бы одно), те же проверки, 200 `{ item }`.
   - `DELETE /api/spec-aliases/[id]` → 204 без тела. Нечисловой id → 400, нет записи → 404.
   - Справочник для проверок берётся свежим: `getSpecOptions({ timeoutMs: 4000, maxAttempts: 1 })`; сайт недоступен → 503 (`SiteApiError` пробрасывается как `ServiceUnavailableError`), **запись не создаётся**.
5. `serviceApi.request` уже умеет `timeoutMs`/`maxAttempts` — использовать их, новых параметров не заводить.

- [ ] **Step 1: Написать падающие unit-тесты** `tests/unit/spec-aliases.test.ts`:
  - «алиас из БД приоритетнее встроенного»: словарь `dollType: ["Кукла моды", "Кукла-малыш"]`, алиас `{ field: "dollType", enValue: "Fashion Doll", ruValue: "Кукла-малыш" }` → `mapSpecValue("dollType", "Fashion Doll").value === "Кукла-малыш"`.
  - «алиас действует только для своего поля»: тот же алиас, `mapSpecValue("material", "Fashion Doll")` → `value === null`, `needsReview === true`.
  - «алиас с ruValue вне справочника игнорируется»: `ruValue: "Нет такого"` → встроенный алиас срабатывает (`"Кукла моды"`), или значение не сопоставлено — если нет встроенного алиаса.
  - «resetSpecAliases очищает состояние» — базовый сброс между тестами.

- [ ] **Step 2: Прогнать — должны упасть**: `bun run test:importer -- spec-aliases`.

- [ ] **Step 3: Реализовать** пункты 1-3 (схема, миграция, `loadSpecAliases`, приоритет, чтение из БД, отпечаток в ключе кэша), прогнать `bun run db:generate`.

- [ ] **Step 4: Написать падающие интеграционные тесты** `tests/integration/spec-aliases-api.test.ts` (на временной БД из `tests/integration/setup.ts`, подписанные запросы через `signedRequest`):
  - «без подписи → 401».
  - «создание валидного алиаса → 201»: `POST { field: "dollType", enValue: "Fashion Doll", ruValue: "Кукла моды" }` → 201, тело `{ item: { id, field, enValue, ruValue } }`.
  - «ruValue не из справочника → 400» и «неизвестное поле → 400».
  - «дубль → 409».
  - «список → 200, items содержит созданный алиас».
  - «изменение → 200», «удаление → 204», «удаление несуществующего → 404».
  - Сайт для проверок — `FakeSite` из `tests/integration/helpers/fake-site.ts`: **добавить в него маршрут `GET /api/internal/catalog/spec-options`**, отдающий маленький фиксированный словарь (`dollType: "Кукла моды"`, `material: "Пластик"`) и `fields`; тест подставляет `env.SITE_INTERNAL_URL` как в `tests/integration/site-api.test.ts`.
  - «словарь недоступен → 503»: `SITE_INTERNAL_URL` на закрытый порт → 503, записи в БД нет.

- [ ] **Step 5: Реализовать** API importer'а (пункт 4) и маршрут в `FakeSite`; прогнать `bun run test:importer:integration`.

- [ ] **Step 6: Проверить и закоммитить**:

```
bun run test:importer && bun run test:importer:integration && bun run test:site && bun run typecheck && bun run lint:all
git add mini-services/importer/prisma mini-services/importer/src mini-services/importer/tests
git commit -m "feat(importer): SpecAlias table, internal CRUD API and alias priority in mapping"
```

---

### Task 4: Прокси сайта и вкладка админки «Словарь»

**Files:**
- Modify: `src/lib/importer-client.ts`
- Create: `src/app/api/importer/spec-aliases/route.ts`
- Create: `src/app/api/importer/spec-aliases/[id]/route.ts`
- Create: `src/components/shop/admin/spec-aliases-tab.tsx`
- Modify: `src/components/shop/admin/admin-panel.tsx`
- Modify: `tests/site/helpers/fake-importer.ts`
- Test: `tests/site/importer-spec-aliases-proxy.test.ts`

**Interfaces:**
- Consumes: importer API из Task 3.
- Produces: `importerRequest` поддерживает `"GET" | "POST" | "PUT" | "DELETE"` (тело отправляется для всех, кроме GET).
- Produces: браузерный контракт `/api/importer/spec-aliases` — GET 200 `{ items }`, POST 201 `{ item }`, PUT 200 `{ item }`, DELETE 204.

**Что делаем:**

1. `importerRequest`: расширить union методов на `PUT | DELETE` и отправлять тело для них (условие `method === "GET"` → иначе тело). Сигнатура подписи не меняется — importer считает хеш сырых байт тела.
2. Прокси сайта (образец — `src/app/api/importer/candidates/[id]/[action]/route.ts`):
   - `GET /api/importer/spec-aliases`: админская cookie → 401 без неё; далее `importerRequest("GET", "/api/spec-aliases")`, ответ проксируется как есть.
   - `POST`: cookie + проверка Origin (403 при чужом Origin) + `readProxyJsonBody` (400/413) → `importerRequest("POST", "/api/spec-aliases", body)`.
   - `PUT/DELETE /api/importer/spec-aliases/[id]`: cookie + Origin; id нечисловой → 400.
   - Ошибки importer'а — через `importerErrorResponse` (4xx пробрасываются, 5xx → общий 502).
3. `FakeImporter` (тестовый): добавить маршруты `GET/POST /api/spec-aliases`, `PUT/DELETE /api/spec-aliases/1` с фиксированными ответами (DELETE → 204 без тела).
4. Вкладка админки:
   - `spec-aliases-tab.tsx` ("use client"): грузит `/api/importer/spec-aliases` и `/api/spec-options`; таблица «поле — EN — RU» с правкой и удалением; форма добавления: выбор поля, выбор RU-значения из справочника (по выбранному полю), текст EN-значения.
   - Список полей и их подписи — из `SPEC_OPTION_FIELDS` сайта (`src/lib/spec-options.ts`); мультиполя (`multi: true`) исключить — алиасы только для скалярных.
   - Ошибки — через `useToast`; после мутации перезагрузка списка.
   - `admin-panel.tsx`: `TabsTrigger value="dictionary"` («Словарь») рядом с «Импорт» + `<TabsContent value="dictionary">` с `<SpecAliasesTab />`.

- [ ] **Step 1: Написать падающий тест прокси** `tests/site/importer-spec-aliases-proxy.test.ts` (по образцу `tests/site/importer-proxy.test.ts`):
  - «GET без админской cookie → 401».
  - «GET с cookie → 200, items проксированы».
  - «POST без Origin → 403».
  - «POST с Origin и cookie → 201, тело проксировано».
  - «PUT → 200», «DELETE → 204», «DELETE без cookie → 401».

- [ ] **Step 2: Прогнать — должны упасть**: `bun run test:site -- importer-spec-aliases`.

- [ ] **Step 3: Реализовать** пункты 1-3 (клиент, прокси, `FakeImporter`), прогнать `bun run test:site`.

- [ ] **Step 4: Реализовать** UI (пункт 4): компонент + вкладка. Проверка вручную: `http://127.0.0.1:3000/?admin=1` → вкладка «Словарь» → добавить алиас → строка появилась → перезагрузка страницы → строка на месте (значит запись в БД importer'а пережила рестарт).

- [ ] **Step 5: Проверить и закоммитить**:

```
bun run test:site && bun run test:importer && bun run typecheck && bun run lint:all
git add src tests/site
git commit -m "feat(site): admin dictionary tab and proxy for EN->RU aliases"
```

---

### Task 5: Живой прогон и уборка

**Files:**
- Delete: `scripts/live-translate-check.ts`, `mini-services/importer/scripts/probe-openrouter.mts`, `dump-translation-cache.mts`, `ollama-probe.mts`, `live-translate-check.mts`
- Modify: `docs/steps/stage-9-enrichment.md` (раздел «Перевод»: слияние характеристик, проверка по справочнику, цепочка моделей, ручной словарь)
- Modify: `mini-services/importer/.env` (не в git): добавить `TRANSLATE_LOCAL_BASE_URL=http://127.0.0.1:11434/v1`, `TRANSLATE_LOCAL_MODEL=qwen2.5:7b`, `TRANSLATE_PROVIDER_CHAIN=openai-compat,openai-compat-local`, `TRANSLATE_TOTAL_TIMEOUT_MS=150000`

**Что делаем:**

1. Поднять стенд: сайт `bun run dev` (3000), importer `bun run dev` (3001); Ollama уже запущен и модель `qwen2.5:7b` скачана.
2. Живой прогон через подписанный `POST /api/translate` (клиент `src/lib/importer-client.ts`) на товаре Barbie Dreamtop: проверить, что в `specs` есть все сопоставленные поля (`dollType`, `material`, `hairColor`, `hairLength`, `hairType`, `character`, `countryOfOrigin`) и что значение вне справочника помечено `[ПРОВЕРИТЬ]` и попало в `warnings`.
3. Прогон с локальной моделью: в `.env` переключить цепочку на `openai-compat-local` и повторить — перевод должен пройти на `qwen2.5:7b`.
4. Проверить, что алиас из Task 3–4 применяется: добавить алиас через админку → повторить перевод → значение пришло по алиасу, а не из кэша.
5. Удалить временные скрипты, поправить раздел «Перевод» в `docs/steps/stage-9-enrichment.md`.
6. Финальная проверка и коммит:

```
bun run test:all && bun run typecheck && bun run lint:all
git add -A
git commit -m "docs(stage-9): manual EN->RU dictionary, provider fallback and verified translation flow"
```

## Вне области

- Разделение перевода по ролям (специалист/общая модель) — по решению владельца отложено до повторного живого сравнения после Task 1-4.
- Мультиполя (`theme`, `ageGroups`, `occasion`) в алиасах и проверке — не поддерживаются (см. таблицу решений).
- Конвертация валют, автопубликация, изменения моделей сайта — не трогаем.
- `TRANSLATE_LOCAL_TIMEOUT_MS` отдельной переменной нет: локальный провайдер использует общий `TRANSLATE_TIMEOUT_MS` и общий бюджет. Если локальная модель не укладывается — поднимать `TRANSLATE_TOTAL_TIMEOUT_MS` вместе с `IMPORTER_LONG_TIMEOUT_MS` на сайте.
