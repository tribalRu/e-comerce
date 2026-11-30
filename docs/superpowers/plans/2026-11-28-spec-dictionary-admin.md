# Справочник характеристик: вкладка админки с полным CRUD — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** В админке сайта появляется вкладка «Справочник» с полным CRUD значений характеристик, чтобы собственные имена и названия серий («Barbie Dreamtop», «Dream Ella») можно было завести один раз и использовать в характеристиках товара и в ручных EN→RU алиасах.

**Architecture:** Справочник `SpecOption` уже живёт в БД сайта, а API `/api/spec-options` (GET/POST/PUT/DELETE) уже полный — не хватает только экрана. Экран новая вкладка `spec-dictionary-tab.tsx`, которая ходит в существующие endpoints сайта и (для счётчиков алиасов) в существующий прокси `/api/importer/spec-aliases`. Два новых серверных куска: `GET /api/spec-options/usage?field=` (сколько товаров используют значение) и блокировка удаления значения, на которое ссылается ручной алиас (проверка через importer, две БД — общей транзакции нет).

**Tech Stack:** Next.js App Router (Route Handlers), React 19 + Radix-обёртки в `src/components/ui`, Prisma + SQLite, Vitest (проект `site`), TypeScript strict.

**Spec:** `docs/superpowers/specs/2026-11-28-spec-dictionary-admin-design.md`

## Global Constraints

- Канонический репозиторий — `E:\Project\e-comerce` (с «e» в «merce»). Каталог `E:\Project\e-comorce` — старый артефакт: не читать, не коммитить; 30.11.2026 он удалён как пустой (снимался харнессом opencode).
- Сайт не пишет в БД importer'а и importer не пишет в БД сайта напрямую: обмен только через HMAC-подписанный API (`INTERNAL_API_SECRET`).
- Importer отвергает `ruValue` алиаса, которого нет в справочнике поля (400) — значит, алиас всегда ссылается на строку `SpecOption`.
- Значение характеристики в товаре — свободная строка (`Product.specs`, JSON), справочник — источник правды для выпадающих списков и для проверки перевода.
- `series` полем справочника **не является** (на сайте это свободный текст, `SPECS_STRING_LIMITS.series`); названия серий заводим в поля «Линейка» (`productLine`) и «Персонаж» (`character`) — отдельное поле `series` в справочник не добавляем.
- UI-компонентов-тестов в репозитории нет (site-тесты — контрактные, по API); проверка UI — ручная в браузере.
- Все команды — из корня репозитория: `bun run test:site`, `bun run test:all`, `bun run typecheck`, `bun run lint:all`.
- Секреты — только в `.env`; в логи и транскрипт не попадают.
- Коммит на каждый задачный блок; в коммит идёт только код задачи.

## Review Focus

- Удаление значения, на которое ссылается ручной алиас, должно быть заблокировано (409), а не оставлять алиас-сироту → Task 2.
- Удаление значения, на которое ссылается ручной алиас, при недоступном importer'е должно давать 503 с внятным текстом, а не молча удалять → Task 2.
- Счётчик «Товаров» должен считать и мультиполя (значение в массиве `specs`), и обычные строковые поля → Task 1.
- Счётчик «Товаров» не должен считать значение другого поля, даже если строка встречается в описании → Task 1.
- Ввод собственного значения (например «Barbie Dreamtop») в поле «Персонаж» должен попадать и в выпадающий список характеристик товара, и в список RU-значений алиаса → Task 3, Task 4.
- Удаление значения-родителя (`hairLength`) каскадно удаляет зависимые значения (`hairType`) — поведение API не меняем, экран обязан его не ломать → Task 3.

---

### Task 1: Счётчики использования значений — API сайта

**Files:**
- Create: `src/app/api/spec-options/usage/route.ts`
- Test: `tests/site/spec-options-usage.test.ts`

**Interfaces:**
- Consumes: `db` (`@/lib/db`), `requireAdmin(request)` (`@/lib/admin-auth`, возвращает `NextResponse | null`), `isSpecOptionField(value)` (`@/lib/spec-options`), `createDraftProduct(overrides)` (`tests/site/helpers/db-helpers.ts`).
- Produces: `GET /api/spec-options/usage?field=<field>` → `200 { field: string; counts: Record<string, number> }`; `401` без админской сессии; `400` при неизвестном поле.

- [ ] **Step 1: Написать падающий тест**

Создать `tests/site/spec-options-usage.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { GET } from "@/app/api/spec-options/usage/route";
import { createDraftProduct } from "./helpers/db-helpers";

const ADMIN = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;

function request(field: string, withAdmin = true): NextRequest {
  return new NextRequest(`http://localhost:3000/api/spec-options/usage?field=${field}`, {
    headers: withAdmin ? { cookie: ADMIN } : {},
  });
}
```

Кейсы:
1. «без админской cookie → 401» — `const response = await GET(request("material", false)); expect(response.status).toBe(401);`
2. «неизвестное поле → 400» — `expect((await GET(request("nosuchfield"))).status).toBe(400);`
3. «значения считаются по товарам» — создать черновики:
   - `specs: JSON.stringify({ material: "Пластик" })`
   - `specs: JSON.stringify({ material: "Пластик" })`
   - `specs: JSON.stringify({ theme: ["Пластик"] })` (другое поле — не считается)
   затем `const body = await (await GET(request("material"))).json();` и `expect(body.counts).toEqual({ "Пластик": 2 });`
4. «мультизначение в массиве считается» — черновик `specs: JSON.stringify({ theme: ["Мода", "Праздник"] })`, запрос `field=theme` → `expect(body.counts).toEqual({ Мода: 1, Праздник: 1 });`
5. «поле без товаров → пустой счётчик» — `field=packaging` → `expect(body.counts).toEqual({});`

- [ ] **Step 2: Прогнать тест и убедиться, что он падает**

Run: `bun run test:site -- spec-options-usage`
Expected: FAIL — «Cannot find module '@/app/api/spec-options/usage/route'».

- [ ] **Step 3: Реализовать route**

`src/app/api/spec-options/usage/route.ts`:

```ts
// GET /api/spec-options/usage?field=<field> — сколько товаров используют
// значение поля характеристики. Для мультиполей значение в массиве тоже
// считается. Ответ: { field, counts: { "<значение>": <товаров> } }.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { isSpecOptionField } from "@/lib/spec-options";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const field = request.nextUrl.searchParams.get("field") ?? "";
    if (!isSpecOptionField(field)) {
      return NextResponse.json({ error: "Неизвестное поле характеристики" }, { status: 400 });
    }

    // shortcut: подсчёт по строке specs (LIKE по ключу поля + разбор JSON).
    // При росте каталога — отдельная таблица связей товар↔значение.
    const rows = await db.product.findMany({
      where: { specs: { contains: `"${field}"` } },
      select: { specs: true },
    });

    const counts: Record<string, number> = {};
    for (const row of rows) {
      const value = readSpecValue(row.specs, field);
      for (const item of value) counts[item] = (counts[item] ?? 0) + 1;
    }

    return NextResponse.json({ field, counts }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("GET /api/spec-options/usage:", error);
    return NextResponse.json({ error: "Не удалось посчитать использование" }, { status: 500 });
  }
}

/** Значения поля из JSON-строки характеристик товара (строка или массив строк). */
function readSpecValue(specs: string, field: string): string[] {
  if (!specs) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(specs);
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const value = (parsed as Record<string, unknown>)[field];
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
}
```

- [ ] **Step 4: Прогнать тест — он должен пройти**

Run: `bun run test:site -- spec-options-usage`
Expected: PASS, 5 passed.

- [ ] **Step 5: Закоммитить**

```bash
git add src/app/api/spec-options/usage/route.ts tests/site/spec-options-usage.test.ts
git commit -m "feat(site): count product usage of spec dictionary values"
```

---

### Task 2: Удаление значения, на которое ссылаются ручной алиас

**Files:**
- Modify: `src/app/api/spec-options/[id]/route.ts` (обработчик `DELETE`)
- Test: `tests/site/spec-options-delete.test.ts`

**Interfaces:**
- Consumes: `importerRequest("GET", "/api/spec-aliases")` (`@/lib/importer-client`, бросает `ImporterUnavailableError`/`ImporterHttpError`), `db` (`@/lib/db`), `requireAdmin(request)`.
- Produces: `DELETE /api/spec-options/[id]` → `200 { ok: true }` (алиасов нет) | `409 { error }` (алиас ссылается на значение) | `503 { error }` (importer недоступен — проверить не удалось) | `404` (нет значения) | `401` (нет сессии).

- [ ] **Step 1: Написать падающий тест**

Создать `tests/site/spec-options-delete.test.ts`:

```ts
import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { DELETE } from "@/app/api/spec-options/[id]/route";
import { FakeImporter } from "./helpers/fake-importer";

const ADMIN = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;
const originalImporterUrl = process.env.IMPORTER_URL;

async function startFake(): Promise<FakeImporter> {
  const fake = await FakeImporter.start();
  process.env.IMPORTER_URL = fake.url;
  return fake;
}

async function deleteOption(id: number): Promise<Response> {
  return DELETE(
    new NextRequest(`http://localhost:3000/api/spec-options/${id}`, {
      method: "DELETE",
      headers: { cookie: ADMIN },
    }),
    { params: Promise.resolve({ id: String(id) }) },
  );
}
```

Кейсы (фейковый importer уже отдаёт `GET /api/spec-aliases` → `{ items: [{ id: 1, field: "dollType", enValue: "Fashion Doll", ruValue: "Кукла моды" }] }`):
1. «без админской cookie → 401» — `expect((await deleteOptionWithoutCookie(id)).status).toBe(401);`
2. «несуществующий id → 404» — `expect((await deleteOption(999999)).status).toBe(404);`
3. «значение, на которое ссылается алиас → 409» — создать `db.specOption.create({ data: { field: "dollType", value: "Кукла моды", parentField: "", parentValue: "", sort: 0 } })`, удалить → `expect(response.status).toBe(409);` и `expect((await response.json()).error).toContain("алIAS")` — точнее: `expect(body.error).toContain("Кукла моды")` и `expect(body.error).toContain("1")`.
4. «значение без алиаса → 200 и строки удалены» — создать `db.specOption.create({ data: { field: "dollType", value: "Тестовая кукла", ... } })`, удалить → 200, `expect(await db.specOption.findUnique({ where: { id } })).toBeNull();`
5. «importer недоступен → 503» — `process.env.IMPORTER_URL = "http://127.0.0.1:41999"` (порт из `tests/setup.ts`, importer не поднят) → удалить свободное значение → `expect(response.status).toBe(503);` и значение осталось в БД.

`afterEach`: вернуть `process.env.IMPORTER_URL = originalImporterUrl`, остановить fake (`fake.stopAndRestart()`).

- [ ] **Step 2: Прогнать тест и убедиться, что он падает**

Run: `bun run test:site -- spec-options-delete`
Expected: FAIL — кейс «409» получает 200 (удаление не проверяет алиасы).

- [ ] **Step 3: Реализовать проверку в DELETE**

В `src/app/api/spec-options/[id]/route.ts`, в обработчике `DELETE`, между чтением `existing` и транзакцией удаления вставить:

```ts
    // Ручной алиас (БД importer'а) ссылается на значение справочника: удаление
    // оставит алиас-сироту, поэтому блокируем и подсказываем, где удалить.
    let aliasCount = 0;
    try {
      const response = await importerRequest<{ items?: Array<{ field: string; ruValue: string }> }>(
        "GET",
        "/api/spec-aliases",
      );
      aliasCount = (response.body.items ?? []).filter(
        (alias) => alias.field === existing.field && alias.ruValue === existing.value,
      ).length;
    } catch {
      return NextResponse.json(
        { error: "Не удалось проверить алиасы: сервис импорта недоступен" },
        { status: 503 },
      );
    }
    if (aliasCount > 0) {
      return NextResponse.json(
        {
          error: `Значение «${existing.value}» используется в ${aliasCount} алиасах — удалите их во вкладке «Словарь»`,
        },
        { status: 409 },
      );
    }
```

И добавить импорт `import { importerRequest } from "@/lib/importer-client";` в начало файла.

- [ ] **Step 4: Прогнать тест — он должен пройти**

Run: `bun run test:site -- spec-options-delete`
Expected: PASS, 5 passed.

- [ ] **Step 5: Прогнать весь набор site-тестов**

Run: `bun run test:site`
Expected: PASS (было 129, станет 139).

- [ ] **Step 6: Закоммитить**

```bash
git add src/app/api/spec-options/[id]/route.ts tests/site/spec-options-delete.test.ts
git commit -m "feat(site): block deleting spec value referenced by a manual alias"
```

---

### Task 3: Вкладка «Справочник» — экран управления значениями

**Files:**
- Create: `src/components/shop/admin/spec-dictionary-tab.tsx`
- Modify: `src/components/shop/admin/admin-panel.tsx` (импорт, `TabsTrigger`, `TabsContent`)
- Modify: `src/components/shop/admin/spec-aliases-tab.tsx` (одна строка-подсказка в описании вкладки)

**Interfaces:**
- Consumes: `SPEC_OPTION_FIELD_KEYS`, `SPEC_OPTION_FIELDS`, `groupSpecOptions`, типы `SpecOptionField`, `SpecOptionItem` (`@/lib/spec-options`); `Button`, `Input`, `Label`, `Select`, `Table`, `AlertDialog` (`@/components/ui/*`); `useToast` (`@/hooks/use-toast`); существующие endpoints: `GET/POST /api/spec-options`, `PUT/DELETE /api/spec-options/[id]`, `GET /api/spec-options/usage?field=`, `GET /api/importer/spec-aliases`.
- Produces: экспорт `export function SpecDictionaryTab()`; в `admin-panel.tsx` — вкладка `value="spec-dictionary"` с подписью «Справочник» (между «Словарь» и «Баннеры»).

- [ ] **Step 1: Написать компонент**

`src/components/shop/admin/spec-dictionary-tab.tsx` — «use client», стиль как в `spec-aliases-tab.tsx` (карточки `rounded-xl border border-gray-200 bg-white p-4 sm:p-5`, таблица `Table`, тосты через `useToast`).

Состояние:
- `options: Record<string, SpecOptionItem[]>` — из `GET /api/spec-options` (через `groupSpecOptions`);
- `field: SpecOptionField` — выбранное поле, по умолчанию первое из `SPEC_OPTION_FIELD_KEYS`;
- `usage: Record<string, number>` — из `GET /api/spec-options/usage?field=<field>`;
- `aliases: Array<{ id: number; field: string; ruValue: string }>` — из `GET /api/importer/spec-aliases` (список грузится один раз; при ошибке — пустой массив, без блокировки экрана);
- форма добавления: `newValue: string`, `newParent: string`;
- правка строки: `editing: { id: number; value: string; parentValue: string } | null`.

Разметка:
1. Заголовок «Справочник характеристик» + пояснение «Значения из этого списка подставляются в характеристики товара и в ручной словарь EN→RU. Свои имена и названия серий добавляйте здесь (например «Barbie Dreamtop» в поле «Персонаж»).» + кнопка «Обновить» (перезагружает справочник, счётчики и алиасы).
2. Слева — список полей: кнопка на поле, подпись `SPEC_OPTION_FIELDS[field].label` и количество значений (`options[field]?.length ?? 0`); активное поле выделено (`bg-[#FCE8E8] text-[#CC0000]`).
3. Справа — таблица значений выбранного поля: колонки «Значение», «Родитель» (только для зависимого поля: `SPEC_OPTION_FIELDS[field].parentField`), «Товаров» (`usage[value] ?? 0`), «Алиасов» (число алиасов с `field === field && ruValue === value`), «Действия» (правка `Pencil`, удаление `Trash2`).
4. Форма добавления над таблицей: `Input` значения (maxLength — `SPEC_OPTION_FIELDS[field].maxLength`), для зависимого поля — `Select` родителя со значениями `options[parentField]`, кнопка «Добавить» (`POST /api/spec-options` с `{ field, value, parentValue }`).
5. Правка строки — инлайн: `Input` значения + (для зависимого поля) `Select` родителя + кнопки «Сохранить» (`PUT /api/spec-options/[id]` с `{ value, parentValue }`) и «Отменить».
6. Удаление — `AlertDialog`: заголовок «Удалить значение?», текст «Значение «X» используется в N товарах и M алиасах. Зависимые значения (для hairLength) удалятся вместе с ним.», кнопки «Отмена» / «Удалить». Ответ 409 → тост с текстом сервера; 200 → тост «Значение удалено» и перезагрузка справочника + счётчиков.

Ошибки загрузки — тост с текстом ответа (как `readError` в `spec-aliases-tab.tsx`: из `{ error }` достаётся строка).

- [ ] **Step 2: Подключить вкладку в `admin-panel.tsx`**

- импорт: `import { SpecDictionaryTab } from "./spec-dictionary-tab";`
- `TabsTrigger` после вкладки «Словарь»:

```tsx
                <TabsTrigger
                  value="spec-dictionary"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Справочник
                </TabsTrigger>
```

- `TabsContent` после блока «Словарь»:

```tsx
              {/* ============ Справочник ============ */}
              <TabsContent value="spec-dictionary" className="mt-5">
                <SpecDictionaryTab />
              </TabsContent>
```

- [ ] **Step 3: Добавить подсказку во вкладку «Словарь»**

В `src/components/shop/admin/spec-aliases-tab.tsx` в абзац-описание (около строки 249) добавить одну строку: «Свои значения (имена, названия серий) добавляются во вкладке «Справочник» — здесь они появляются в списке RU-значений.»

- [ ] **Step 4: Проверить типы и линт**

Run: `bun run typecheck` и `bun run lint:all`
Expected: exit 0, ошибок нет.

- [ ] **Step 5: Проверить в браузере (ручная проверка)**

1. Поднять сайт: `bun run dev` (порт 3000) и убедиться, что порт отвечает (`curl -s -o NUL -w "%{http_code}" http://127.0.0.1:3000` → 200).
2. Войти в админку, открыть вкладку «Справочник».
3. Выбрать поле «Персонаж», добавить значение `Barbie Dreamtop` → строка появилась в таблице, счётчик «Товаров» = 0.
4. Нажать «Обновить» → значение осталось (справочник переживает перезагрузку страницы).
5. Переименовать значение → новое имя в таблице.
6. Удалить значение → исчезло из таблицы; счётчики обновились.
7. В форме товара (вкладка «Товары» → «Редактировать») в поле «Персонаж» значение `Barbie Dreamtop` есть в выпадающем списке.
8. Во вкладке «Словарь» выбрать поле «Персонаж» → `Barbie Dreamtop` есть в списке RU-значений; создать алиас `Dreamtop → Barbie Dreamtop` → вкладка «Словарь» показывает его.

- [ ] **Step 6: Закоммитить**

```bash
git add src/components/shop/admin/spec-dictionary-tab.tsx src/components/shop/admin/admin-panel.tsx src/components/shop/admin/spec-aliases-tab.tsx
git commit -m "feat(site): add spec dictionary management tab to admin"
```

---

### Task 4: Сквозная проверка и запись в документацию этапа

**Files:**
- Modify: `docs/steps/stage-9-enrichment.md`

**Interfaces:**
- Consumes: всё из Tasks 1–3.

- [ ] **Step 1: Прогнать полный набор тестов**

Run: `bun run test:all`
Expected: PASS — python 32, unit 540, integration 53, site 139 (было 129 + 5 + 5).

- [ ] **Step 2: Прогнать typecheck и lint**

Run: `bun run typecheck`, затем `bun run lint:all`
Expected: exit 0 оба.

- [ ] **Step 3: Дополнить `docs/steps/stage-9-enrichment.md`**

В разделе про ручной словарь/справочник добавить: «Справочник значений характеристик управляется из админки, вкладка «Справочник» (добавление, переименование, удаление). Ручной алиас вкладки «Словарь» ссылается на значение справочника: удаление значения, на которое ссылается алиас, блокируется (409) — сначала удалите алиас.»

- [ ] **Step 4: Проверить живой импорт нового значения (end-to-end)**

1. Добавить через API значение `Barbie Dreamtop` в поле `character`: `curl` POST `/api/spec-options` с админской cookie и Origin.
2. Проверить, что importer видит значение: `GET /api/internal/catalog/spec-options` (HMAC) содержит `character` / `Barbie Dreamtop`.
3. Создать алиас `character` / `Dreamtop` → `Barbie Dreamtop` через прокси `/api/importer/spec-aliases` → 201.
4. Убедиться, что удаление значения `Barbie Dreamtop` теперь даёт 409 (алиас ссылается на него).

- [ ] **Step 5: Закоммитить**

```bash
git add docs/steps/stage-9-enrichment.md
git commit -m "docs(stage-9): note spec dictionary management in admin"
```

---

## Вне плана (осознанно)

- Поле `series` в справочнике — не добавляем: на сайте это свободный текст; названия серий заводим в «Линейку»/`productLine` и «Персонаж»/`character`.
- Массовое редактирование, импорт справочника из CSV/JSON, история изменений, перестановка значений (`sort`) — не входят.
- Каскадное удаление алиасов из двух БД при удалении значения — не делаем: предсказуемое сообщение админу вместо молчаливых сюрпризов.
- Индекс использования значений (отдельная таблица «товар↔значение») — не входит; пока сканирование `Product.specs` по ключу поля.
- Извлечение характеристик из адаптеров скраперов (`scrapedSpecsSchema` никем не заполняется) — отдельная задача, решение владельца не принято.
