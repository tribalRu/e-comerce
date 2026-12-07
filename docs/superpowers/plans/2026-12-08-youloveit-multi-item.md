# YouLoveIt: мульти-товарная страница через «Разнести»

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Страница YouLoveIt с несколькими куклами собирается в «Ссылках на товар» → «Разнести» как несколько вариантов источников одной карточки.

**Architecture:** YouLoveIt-адаптер получает `fetchMany(url)`; `/api/sources/collect` возвращает `{ source, variants }`. Assemble-маршрут сайта обновляет выбранную строку первым вариантом и upsert'ит остальные строками с URL-якорем `#<slug-куклы>`; галерею пополняет только первый.

**Tech Stack:** TS strict, zod, Vitest (site/importer), Python-сайдкар (не меняется).

**Spec:** `docs/superpowers/specs/2026-12-07-shipper-originals-design.md` (контекст источников) + решение в переписке.

## Global Constraints

- Первичный импорт URL и воркер не меняются: мульти-страница там по-прежнему ошибка.
- Старый контракт `{ source }` остаётся рабочим (первый вариант в `source`).
- Галерею товара пополняет только первый вариант; остальные живут в `ProductSource.photos`.

---

### Task 1: Importer — mapPayloadItems и fetchMany

**Files:**
- Modify: `mini-services/importer/src/lib/scrapers/youloveit.ts`
- Test: `mini-services/importer/tests/unit/youloveit-multi.test.ts` (new)

**Interfaces:**
- Produces: `export function mapPayloadItems(payload: YouLoveItPayload, url: string, includeCreditedPhotos: boolean, includeDescription: boolean): NormalizedItem[]`
- Produces: `YouLoveItScraperAdapter.fetchMany(url: string): Promise<NormalizedItem[]>`

- [ ] Step 1: тест — payload с 2 items даёт 2 NormalizedItem с разными name и своими images; 1 item → 1; 0 items → InvalidScrapedDataError.
- [ ] Step 2: `bun run test:importer -- youloveit-multi` → FAIL.
- [ ] Step 3: вынести построение одного item в `mapItem(payload, item, url, …)`; `mapPayloadItems` маппит все; `mapPayload` = единственный или throw (прежнее сообщение для воркера); `fetchMany` = script+raw save+`mapPayloadItems` (общий приватный `run(url)` не дублирует запуск).
- [ ] Step 4: PASS + полный importer-прогон.
- [ ] Step 5: commit.

### Task 2: Importer — collectSource variants

**Files:**
- Modify: `mini-services/importer/src/lib/sources/collect.ts`, `mini-services/importer/src/app/api/sources/collect/route.ts`
- Test: `mini-services/importer/tests/unit/collect-variants.test.ts` (new)

**Interfaces:**
- Produces: `collectSource(url, productId): Promise<{ source: CollectedSource; variants: CollectedSource[] }>`

- [ ] Step 1: тест с подменённым getScraper: youloveit-адаптер с `fetchMany` → `variants.length === 2`, `source` = первый, у каждого свои photos (register-заглушка).
- [ ] Step 2: FAIL.
- [ ] Step 3: реализовать: `fetchMany` при наличии метода, processImages на каждый item; остальные источники → variants = [source].
- [ ] Step 4: PASS.
- [ ] Step 5: commit.

### Task 3: Сайт — assemble upsert вариантов

**Files:**
- Modify: `src/app/api/products/[id]/sources/assemble/route.ts`
- Test: `tests/site/product-sources-variants.test.ts` (new по образцу `product-sources.test.ts`)

**Interfaces:**
- Consumes: `variants?: CollectedSource[]` в ответе importer'а.

- [ ] Step 1: тест: importer отвечает `source` + 2 `variants` → после assemble у товара 3 строки ProductSource (выбранная обновлена, 2 созданы с URL-якорями `#…`), галерея пополнена только фото первого варианта; повтор идемпотентен.
- [ ] Step 2: FAIL.
- [ ] Step 3: `collectedSourceSchema` + `variants`; первый вариант — прежняя транзакция; остальные `productSource.upsert` с `url = `${row.url}#${slugifyName(variant.name) || index}``, photos из своей строки, статус ok.
- [ ] Step 4: PASS + `bun run test:site`.
- [ ] Step 5: commit.

### Task 4: Документация

- [ ] `docs/production-deploy.md`/`README` importer: короткая строка про мульти-вариант (опционально). Commit.
