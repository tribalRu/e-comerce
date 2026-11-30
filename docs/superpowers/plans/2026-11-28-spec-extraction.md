# Извлечение характеристик товара: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Импорт по живой ссылке даёт заполненные характеристики: детерминированный разбор там, где источник отдаёт структуру, LLM-извлечение — там, где есть только текст, и корректный EN→RU-перевод с учётом справочника.

**Architecture:** Новый модуль `spec-shape` — зеркало формы характеристик сайта (типы, лимиты, нормализатор). Новый модуль `scrapers/specs` — детерминированный разбор EN-подписей Amazon (`productInformation`) и Walmart (склеенные `features`). Новая стадия `extract-specs` — LLM-вызов, возвращающий EN-пары; их переводит существующий пайплайн перевода, который дорабатывается: мультиполя и числа больше не выбрасываются, а справочник передаётся в промпт.

**Tech Stack:** TypeScript (strict), zod, Vitest, Next.js 16 App Router (сайт), pino (логи), OpenAI-совместимые провайдеры (цепочка `TRANSLATE_PROVIDER_CHAIN`).

**Spec:** `docs/superpowers/specs/2026-11-28-spec-extraction-design.md` — план реализует спеку, решения владельца зафиксированы в ней.

## Global Constraints

- Импорт **не трогает** `price` (рубли) и `status`: цена и публикация только вручную.
- Importer **не пишет** в БД каталога напрямую — только HMAC `/api/internal/catalog/*`.
- Ошибка любой стадии обогащения **не ломает импорт**: товар остаётся черновиком с EN-данными.
- `SCRAPER_MODE=stub` полностью отключает извлечение и перевод.
- Внешние данные (ответ LLM, ответ провайдера) валидируются **zod**; никаких «сырых» доверий.
- Значения характеристик — **EN** до стадии перевода; RU появляется только после `translateProduct`.
- Секреты не логируются и не попадают в репозиторий.
- Поля характеристик, типы и лимиты берутся из **зеркала сайта** в `spec-shape.ts` (сайт — источник правды; правка сайта требует правки зеркала).
- `series` в справочнике **нет** (свободный текст). Маркер `[ПРОВЕРИТЬ]` получают
  только поля, для которых на сайте заведены значения: у `series` и `highlights`
  сверять нечего, а маркер виден покупателю (решение владельца 28.11.2026).
- Рабочий каталог: `E:\Project\e-comerce` (с «e» в «merce»). Каталог `E:\Project\e-comorce` — старый артефакт, **не читать и не коммитить**; 30.11.2026 он удалён как пустой (снимался харнессом opencode).
- Коммиты разрешены, каждый логичный блок — отдельным коммитом; ветка `main`, без worktree (решение владельца).

## Review Focus

Каждый пункт — класс ввода или отказа, который спека подразумевает, но не описывает; для каждого в плане есть тест.

1. **Ответ LLM содержит поле, которого нет на сайте** (`"height": "30 cm"`, `"foo": "bar"`) → поле отбрасывается, товар не падает, сайт не получает 400.
2. **Ответ LLM содержит строку там, где сайт ждёт список** (`theme: "Fashion"`) → значение превращается в `["Fashion"]`, сайт принимает.
3. **Ответ LLM содержит число вне диапазона** (`releaseYear: 1200`, `pieces: -1`) → поле отбрасывается.
4. **Значение длиннее лимита поля** (`character` — 200 символов при лимите 80) → обрезается по лимиту, а не роняет импорт.
5. **Повторный перевод карточки** («Перевести заново») получает от сайта уже RU-значения → модель не переводит их второй раз и не выдумывает новое значение.
6. **Источник вернул подпись, которой нет в таблице** (`"Display"`, `"Compatible OS"`) → характеристика не создаётся, импорт не ломается.
7. **У Walmart значение склеено с подписью** (`"Age groupAdult"`) → подпись «Age group» отделяется, значение «Adult» попадает в `ageGroups`.

---

### Task 1: Форма характеристик и детерминированный разбор Amazon/Walmart

**Files:**
- Create: `mini-services/importer/src/lib/spec-shape.ts`
- Create: `mini-services/importer/src/lib/scrapers/specs.ts`
- Modify: `mini-services/importer/src/lib/scrapers/amazon.ts` (заполнить `item.specs`)
- Modify: `mini-services/importer/src/lib/scrapers/walmart.ts` (заполнить `item.specs`)
- Test: `mini-services/importer/tests/unit/spec-shape.test.ts`
- Test: `mini-services/importer/tests/unit/specs-extract.test.ts`

**Interfaces:**
- Produces `mini-services/importer/src/lib/spec-shape.ts`:
  - `export interface SpecFieldMeta { type: "string" | "list" | "number" | "bool"; maxLength?: number; maxItems?: number; min?: number; max?: number; integer?: boolean; hint: string }`
  - `export const SPEC_FIELDS: Record<string, SpecFieldMeta>` — зеркало сайта (`src/app/api/products/_shared.ts`: `SPECS_STRING_LIMITS`, `SPECS_LIST_LIMITS`, `SPECS_BOOL_FIELDS`, `SPECS_NUMBER_LIMITS`) + `hint` для LLM.
  - `export function normalizeSpecs(raw: unknown): Record<string, unknown>` — приводит произвольный объект к форме сайта.
  - `export function isSpecField(key: string): boolean`
- Produces `mini-services/importer/src/lib/scrapers/specs.ts`:
  - `export function extractSpecsFromPairs(pairs: unknown): Record<string, unknown>` — Amazon: `[{ name, value }]`.
  - `export function extractSpecsFromFeatures(features: unknown): Record<string, unknown>` — Walmart: склеенные строки.
  - Обе функции на выходе дают `normalizeSpecs(...)`.

- [ ] **Step 1: Написать падающие тесты нормализатора** — `tests/unit/spec-shape.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { normalizeSpecs } from "../../src/lib/spec-shape";

describe("normalizeSpecs", () => {
  it("строка обрезается по лимиту поля", () => {
    expect(normalizeSpecs({ material: "x".repeat(200) }).material).toHaveLength(80);
  });

  it("неизвестный ключ и пустое значение отбрасываются", () => {
    expect(normalizeSpecs({ foo: "bar", material: "   " })).toEqual({});
  });

  it("строка в списковом поле превращается в массив", () => {
    expect(normalizeSpecs({ theme: "Fashion" }).theme).toEqual(["Fashion"]);
  });

  it("лишние элементы списка отбрасываются", () => {
    const values = Array.from({ length: 12 }, (_, i) => `Theme ${i}`);
    expect(normalizeSpecs({ theme: values }).theme).toHaveLength(10);
  });

  it("число вне диапазона и дробное отбрасываются", () => {
    expect(normalizeSpecs({ releaseYear: 1200 })).toEqual({});
    expect(normalizeSpecs({ pieces: 2.5 })).toEqual({});
  });

  it("число из строки берётся первым целым", () => {
    expect(normalizeSpecs({ ageMaxYears: "4 years" }).ageMaxYears).toBe(4);
  });

  it("булево из строки распознаётся", () => {
    expect(normalizeSpecs({ chokingHazard: "yes" }).chokingHazard).toBe(true);
    expect(normalizeSpecs({ batteriesRequired: "нет" }).batteriesRequired).toBe(false);
    expect(normalizeSpecs({ collectible: "maybe" })).toEqual({});
  });
});
```

- [ ] **Step 2: Прогнать тест — должен упасть** (`bun run test:importer -- spec-shape`): FAIL, модуль `src/lib/spec-shape.ts` не найден.

- [ ] **Step 3: Реализовать `spec-shape.ts`** — `SPEC_FIELDS` со значениями сайта:
  строковые: `dollType` 80, `productLine` 80, `license` 80, `character` 80, `characterGroup` 80, `material` 80, `hairColor` 60, `hairLength` 60, `hairType` 60, `eyeColor` 60, `skinTone` 60, `articulation` 120, `batteryType` 60, `countryOfOrigin` 60, `series` 80, `activity` 80, `packaging` 120, `warranty` 120;
  списковые: `theme` (10×60), `ageGroups` (6×40), `occasion` (8×60), `highlights` (12×300);
  булевы: `chokingHazard`, `batteriesRequired`, `collectible`;
  числа: `ageMaxYears` 0–21 int, `pieces` 0–100000 int, `releaseYear` 1900–2100 int.
  Поля `dimensions` и веса в зеркале **нет** (разбор отложен).
  `normalizeSpecs`: строки — trim + `slice(0, maxLength)`, пустое отбросить; списки — строка → массив из одного элемента, массив → фильтр непустых строк + `slice(0, maxItems)`; числа — из числа или из первого целого в строке (`/\d+/`), проверка диапазона и целочисленности; булевы — из boolean или строки (`yes/no/true/false/да/нет`, регистр не важен), иначе отбросить; неизвестные ключи отбросить.
  `hint` для каждого поля — короткая подсказка на русском для промпта LLM (например `material`: «материал куклы и одежды», `hairType`: «укладка/тип волос», `ageMaxYears`: «максимальный возраст ребёнка, лет»).

- [ ] **Step 4: Прогнать тест — должен пройти** (`bun run test:importer -- spec-shape`): PASS, 7 тестов.

- [ ] **Step 5: Написать падающие тесты разбора** — `tests/unit/specs-extract.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  extractSpecsFromFeatures,
  extractSpecsFromPairs,
} from "../../src/lib/scrapers/specs";

describe("extractSpecsFromPairs (Amazon)", () => {
  it("подпись и значение превращаются в характеристику", () => {
    expect(extractSpecsFromPairs([{ name: "Material", value: "Vinyl" }])).toEqual({ material: "Vinyl" });
  });

  it("неизвестная подпись игнорируется", () => {
    expect(extractSpecsFromPairs([{ name: "ASIN", value: "B0CHX2XFLN" }])).toEqual({});
  });

  it("дата первого появления даёт год выпуска", () => {
    expect(extractSpecsFromPairs([{ name: "Date First Available", value: "September 12, 2023" }]))
      .toEqual({ releaseYear: 2023 });
  });

  it("количество деталей становится числом", () => {
    expect(extractSpecsFromPairs([{ name: "Number of pieces", value: "3" }])).toEqual({ pieces: 3 });
  });
});

describe("extractSpecsFromFeatures (Walmart)", () => {
  it("склеенная подпись отделяется от значения", () => {
    expect(extractSpecsFromFeatures(["Age groupAdult"])).toEqual({ ageGroups: ["Adult"] });
  });

  it("самая длинная подпись выигрывает", () => {
    expect(extractSpecsFromFeatures(["Material typeVinyl"])).toEqual({ material: "Vinyl" });
  });

  it("неизвестная подпись пропускается", () => {
    expect(extractSpecsFromFeatures(["Display LCD"])).toEqual({});
  });
});
```

- [ ] **Step 6: Прогнать тест — должен упасть** (`bun run test:importer -- specs-extract`): FAIL, модуль `src/lib/scrapers/specs.ts` не найден.

- [ ] **Step 7: Реализовать `scrapers/specs.ts`**:
  - таблица правил подписей: массив `{ label: string; field: string }` с исходным написанием (для отрезания значения в Walmart) и правилом сопоставления: сравнение подписей по нормализованному виду (нижний регистр, только буквы и цифры).
  - правила (нормализованная подпись → поле): `material`, `materialtype`, `fabric` → `material`; `countryoforigin`, `countryregionoforigin` → `countryOfOrigin`; `recommendedage`, `agerange`, `age` → `ageMaxYears`; `agegroup` → `ageGroups`; `numberofpieces`, `numberofitems`, `pieces` → `pieces`; `datefirstavailable`, `releasedate`, `releaseyear` → `releaseYear`; `dolltype`, `typeofdoll` → `dollType`; `character`, `dollname` → `character`; `series`, `collection` → `productLine`; `theme` → `theme`; `haircolor` → `hairColor`; `hairlength` → `hairLength`; `hairstyle`, `hairtype` → `hairType`; `eyecolor` → `eyeColor`; `skintone` → `skinTone`; `articulation`, `jointtype` → `articulation`; `batterytype` → `batteryType`; `batteriesrequired` → `batteriesRequired`; `chokinghazard` → `chokingHazard`; `warranty` → `warranty`; `packaging` → `packaging`; `activity`, `playset` → `activity`; `license`, `franchise` → `license`.
  - `extractSpecsFromPairs`: принимает массив объектов `{ name, value }` (регистр полей не важен), сопоставляет подпись, значение — строка; для `releaseYear` год вытаскивается из даты (`/\b(19|20)\d{2}\b/`), иначе значение как есть.
  - `extractSpecsFromFeatures`: для каждой строки ищется самая длинная подпись, которой строка начинается (сравнение без учёта регистра); значение — остаток строки после подписи, trim; подходящей подписи нет — строка пропускается.
  - обе функции в конце вызывают `normalizeSpecs`.

- [ ] **Step 8: Прогнать тест — должен пройти** (`bun run test:importer -- specs-extract`): PASS, 7 тестов.

- [ ] **Step 9: Подключить разбор к адаптерам** — в `amazon.ts` (в `parseAmazonProduct`, после вычисления `description`) и `walmart.ts` (в `parseWalmartProduct`):
  - Amazon: `const specs = extractSpecsFromPairs(body.productInformation); if (Object.keys(specs).length > 0) item.specs = specs;`
  - Walmart: `const specs = extractSpecsFromFeatures(pickArray(body, ["features"])); if (Object.keys(specs).length > 0) item.specs = specs;`
  - `item` — существующий `Record<string, unknown>`, который уходит в `validateNormalizedItem`.

- [ ] **Step 10: Прогнать существующие тесты адаптеров** (`bun run test:importer -- scrapers/amazon scrapers/walmart`): PASS. Если фикстуры адаптеров проверяют точное равенство `NormalizedItem` — дополнить ожидания полем `specs`.

- [ ] **Step 11: Коммит**

```bash
git add mini-services/importer/src/lib/spec-shape.ts mini-services/importer/src/lib/scrapers/specs.ts mini-services/importer/src/lib/scrapers/amazon.ts mini-services/importer/src/lib/scrapers/walmart.ts mini-services/importer/tests/unit/spec-shape.test.ts mini-services/importer/tests/unit/specs-extract.test.ts
git commit -m "feat(importer): extract product specs from Amazon and Walmart attributes"
```

---

### Task 2: Починка пайплайна перевода (мультиполя, числа, справочник в промпте)

**Files:**
- Modify: `mini-services/importer/src/lib/spec-map.ts`
- Modify: `mini-services/importer/src/lib/translate/index.ts`
- Modify: `mini-services/importer/src/lib/translate/template.ts` (поднять `TEMPLATE_VERSION`)
- Test: `mini-services/importer/tests/unit/spec-map.test.ts` (дополнение)
- Test: `mini-services/importer/tests/unit/translate-specs.test.ts` (дополнение)
- Test: `mini-services/importer/tests/unit/translate-orchestrator.test.ts` (дополнение)

**Interfaces:**
- Consumes: `SPEC_FIELDS` из `src/lib/spec-shape.ts` (Task 1) — лимиты полей берутся оттуда, дублирующий `MAX_LENGTHS` в `translate/index.ts` удаляется.
- Produces (новые сигнатуры, используются Task 3 и существующим кодом):
  - `mapSpecs(raw: Record<string, unknown>): SpecMappingResult`, где `SpecMappingResult = { mapped: Record<string, string | string[]>; unmatched: Record<string, string | string[]>; passthrough: Record<string, number | boolean> }`
  - `validateSpecsOutput(parsed: Record<string, unknown>, mapped: Record<string, string | string[]>, dictionary: SpecOptionRow[] | null): { specs: Record<string, unknown>; warnings: string[] }`

- [ ] **Step 1: Написать падающие тесты маппинга** — дописать в `tests/unit/spec-map.test.ts`:

```ts
it("список сопоставляется по элементам", () => {
  const result = mapSpecs({ ageGroups: ["Preschool"] });
  expect(result.mapped.ageGroups).toEqual(["Дошкольники"]);
});

it("число переносится насквозь", () => {
  const result = mapSpecs({ releaseYear: 2023 });
  expect(result.passthrough.releaseYear).toBe(2023);
});

it("уже русское значение не уходит в LLM", () => {
  const result = mapSpecs({ series: "Dream Ella" });
  expect(result.mapped.series).toBe("Dream Ella");
  expect(result.unmatched.series).toBeUndefined();
});
```

- [ ] **Step 2: Прогнать тест — должен упасть** (`bun run test:importer -- spec-map`): FAIL — `result.passthrough` не существует, список не сопоставляется.

- [ ] **Step 3: Реализовать `mapSpecs` и `mapSpecValue` в `src/lib/spec-map.ts`**:
  - `mapSpecValue` после встроенных алиасов: значение, в котором не меньше половины букв — кириллица, возвращается как есть (`{ value: trimmed, needsReview: true }`) — повторный перевод не гоняет RU в LLM.
  - `mapSpecs`: строки — как сейчас; массивы строк — каждый элемент через `mapSpecValue`, сопоставленные собираются в массив, несопоставленные — в `unmatched[field]` (массивом); числа и булевы — в `passthrough[field]`.

- [ ] **Step 4: Прогнать тест — должен пройти** (`bun run test:importer -- spec-map`): PASS.

- [ ] **Step 5: Написать падающие тесты слияния** — дописать в `tests/unit/translate-specs.test.ts`:

```ts
it("мультиполе не выбрасывается", () => {
  const result = validateSpecsOutput({ specs: {} }, { ageGroups: ["Дошкольники"] }, dictionary);
  expect(result.specs.ageGroups).toEqual(["Дошкольники"]);
});

it("элемент списка вне справочника помечается", () => {
  const result = validateSpecsOutput({ specs: {} }, { ageGroups: ["Школьники"] }, dictionary);
  expect(result.specs.ageGroups).toEqual(["Школьники [ПРОВЕРИТЬ]"]);
  expect(result.warnings).toHaveLength(1);
});
```

- [ ] **Step 6: Прогнать тест — должен упасть** (`bun run test:importer -- translate-specs`): FAIL — мультиполя выбрасываются.

- [ ] **Step 7: Реализовать слияние в `src/lib/translate/index.ts`**:
  - `validateSpecsOutput` больше не пропускает `LIST_FIELDS`: для списка каждый элемент проверяется по справочнику поля, неизвестный получает `[ПРОВЕРИТЬ]` (длина элемента — по `SPEC_FIELDS[field].maxLength`), список сохраняется массивом.
  - Числа и булевы из `passthrough` переносятся в результат без проверки по справочнику.
  - `MAX_LENGTHS`/`LIST_FIELDS` в `translate/index.ts` заменяются лимитами из `SPEC_FIELDS` (дублирование снимается).
  - `translateProduct` передаёт `passthrough` в `validateSpecsOutput` (сигнатура: `validateSpecsOutput(parsed, mapped, dictionary, passthrough?)` — `passthrough` необязательный, чтобы не ломать существующие вызовы в тестах).

- [ ] **Step 8: Прогнать тест — должен пройти** (`bun run test:importer -- translate-specs`): PASS.

- [ ] **Step 9: Написать падающий тест промпта** — дописать в `tests/unit/translate-orchestrator.test.ts`: тест с фейковым провайдером (он уже есть в файле) проверяет, что в `system`/`user` попали допустимые значения справочника для поля с непереведённым значением: при `specs: { hairColor: "light brown" }` и справочнике, где `hairColor` = `["Блонд", "Брюнет"]`, в тексте запроса есть «Блонд» и «Брюнет».

- [ ] **Step 10: Прогнать тест — должен упасть** (`bun run test:importer -- translate-orchestrator`): FAIL — справочника в промпте нет.

- [ ] **Step 11: Реализовать блок справочника в промпте** — в `src/lib/translate/index.ts`:
  - `buildSystemPrompt(brandRu, unmatched, dictionary)` получает третьим аргументом справочник и добавляет правило «для перечисленных полей используй ТОЛЬКО эти значения: …» — блок строится только для полей, у которых есть значения в `unmatched` (чтобы не раздувать промпт).
  - `runLlm` передаёт справочник в `buildSystemPrompt`.
  - В `src/lib/translate/template.ts` поднять `TEMPLATE_VERSION` (значение — новое, например `"9"`), чтобы старые ответы из кэша не подставлялись.

- [ ] **Step 12: Прогнать тест — должен пройти** (`bun run test:importer -- translate-orchestrator`): PASS.

- [ ] **Step 13: Прогнать весь unit-набор импортёра** (`bun run test:importer`): PASS без регрессий.

- [ ] **Step 14: Коммит**

```bash
git add mini-services/importer/src/lib/spec-map.ts mini-services/importer/src/lib/translate/index.ts mini-services/importer/src/lib/translate/template.ts mini-services/importer/tests/unit/spec-map.test.ts mini-services/importer/tests/unit/translate-specs.test.ts mini-services/importer/tests/unit/translate-orchestrator.test.ts
git commit -m "fix(importer): keep list and numeric specs through translation, show dictionary to model"
```

---

### Task 3: LLM-извлечение характеристик из текста товара

**Files:**
- Create: `mini-services/importer/src/lib/extract-specs/index.ts`
- Create: `mini-services/importer/src/lib/extract-specs/prompt.ts`
- Modify: `mini-services/importer/src/worker/processor.ts` (вызов стадии между `scrape(item)` и `createDraft`)
- Test: `mini-services/importer/tests/unit/extract-specs.test.ts`

**Interfaces:**
- Consumes: `SPEC_FIELDS` и `normalizeSpecs` из `src/lib/spec-shape.ts` (Task 1); `translationChain()` из `src/lib/translate/providers` (существующий).
- Produces:
  - `src/lib/extract-specs/index.ts`:
    - `export interface ExtractSpecsInput { name: string; description?: string | null; brand?: string | null }`
    - `export interface ExtractSpecsResult { specs: Record<string, unknown>; provider: string }`
    - `export async function extractSpecs(input: ExtractSpecsInput): Promise<ExtractSpecsResult | null>` — `null`, если `SCRAPER_MODE=stub`, нет настроенного провайдера или описание пустое; ошибка провайдера — исключение (`ScraperError`).
  - `src/lib/extract-specs/prompt.ts`:
    - `export function buildExtractPrompts(input: { name: string; description: string }): { system: string; user: string }`

- [ ] **Step 1: Написать падающие тесты стадии** — `tests/unit/extract-specs.test.ts`:
  - «валидный ответ модели превращается в характеристики»: фейковый провайдер отвечает `{"specs": {"character": "Dream Ella", "theme": "Fashion", "releaseYear": 2023, "height": "30 cm"}}` → результат содержит `character: "Dream Ella"`, `theme: ["Fashion"]`, `releaseYear: 2023`; ключ `height` отсутствует (его нет в `SPEC_FIELDS`).
  - «невалидный ответ → исключение, не тишина»: фейковый провайдер отвечает `не JSON` → `extractSpecs` бросает ошибку.
  - «нет настроенного провайдера → null»: при `SCRAPER_MODE=stub` → `null`.
  - «пустое описание → null».

- [ ] **Step 2: Прогнать тест — должен упасть** (`bun run test:importer -- extract-specs`): FAIL, модуль не найден.

- [ ] **Step 3: Реализовать `prompt.ts`**:
  - `system`: «Ты извлекаешь характеристики товара для интернет-магазина кукол. Отвечай ТОЛЬКО валидным JSON: {"specs": {...}}. Ключи — только из списка ниже. Значения — на языке оригинала (обычно английский), не переводи. Не выдумывай: бери только то, что прямо написано в тексте. Если данных нет — не включай поле. Для списочных полей возвращай массив строк, для числовых — число, для логических — true/false.»
  - список полей — из `SPEC_FIELDS`: ключ, тип (`string`/`list`/`number`/`bool`), подсказка `hint`.
  - `user`: JSON с `name` и `description` (описание обрезается до 6000 символов).

- [ ] **Step 4: Реализовать `index.ts`**:
  - цепочка провайдеров — `translationChain().filter((p) => p.isConfigured())`; пустая цепочка или `SCRAPER_MODE=stub` → `null`.
  - бюджет времени — как у перевода: `deadline = Date.now() + env.TRANSLATE_TOTAL_TIMEOUT_MS`, `provider.complete(system, user, { deadline })`.
  - ответ разбирается как JSON (как `parseModelJson` в переводе): нечитаемый ответ → `ScraperError`.
  - `specs` из ответа → `normalizeSpecs(...)`; пустой результат → `{ specs: {}, provider }`.
  - ошибки провайдера: `ProviderNotConfiguredError` → следующий провайдер; остальные ошибки → лог и следующий провайдер; если не сработал ни один и были реальные ошибки → `ScraperError` с перечислением; если не сработал ни один, но все были «не настроены» → `null`.

- [ ] **Step 5: Прогнать тест — должен пройти** (`bun run test:importer -- extract-specs`): PASS.

- [ ] **Step 6: Подключить стадию к воркеру** — в `src/worker/processor.ts`:
  - новая мягкая функция `extractSpecsSafely(scraped: NormalizedItem): Promise<NormalizedItem>`: вызывает `extractSpecs({ name, description, brand })`; при `null` возвращает товар без изменений; при исключении — `logger.warn` и товар без изменений; при успехе — `{ ...scraped, specs: { ...extracted.specs, ...scraped.specs } }` (детерминированные значения приоритетнее: они кладутся последними).
  - в `processItem`: `const scraped = await extractSpecsSafely(await scrape(item));` — до `createDraft`.
  - в `processRefreshItem`: `const scraped = await extractSpecsSafely(await scrape(item));` — до `updateScrapeData` (refresh отправляет EN-характеристики, как сейчас).

- [ ] **Step 7: Прогнать тесты воркера** (`bun run test:importer -- worker/processor`): PASS без регрессий.

- [ ] **Step 8: Коммит**

```bash
git add mini-services/importer/src/lib/extract-specs mini-services/importer/src/worker/processor.ts mini-services/importer/tests/unit/extract-specs.test.ts
git commit -m "feat(importer): extract product specs from source text with LLM"
```

---

### Task 4: Сквозная проверка и документация

**Files:**
- Modify: `docs/steps/stage-9-enrichment.md`

- [ ] **Step 1: Прогнать полный набор тестов** — `bun run test:all` (python + unit + integration + site): все наборы PASS.

- [ ] **Step 2: Прогнать typecheck и lint** — `bun run typecheck` и `bun run lint:all`: без ошибок.

- [ ] **Step 3: Живой импорт Amazon** — поднять сайт (`bun run dev`, порт 3000) и importer (`cd mini-services/importer && bun run dev`, порт 3001), проверить, что порты отвечают; в админке добавить ссылку Amazon на куклу и дождаться статуса `created`; проверить в карточке товара: характеристики заполнены (материал, тип/персонаж, цвет/длина волос, возраст), значения без `[ПРОВЕРИТЬ]`, если они есть в справочнике.

- [ ] **Step 4: Живой импорт Mattel** — то же для ссылки `shop.mattel.com`: характеристики извлечены из текста и переведены.

- [ ] **Step 5: Проверить идемпотентность повторного перевода** — в карточке нажать «Перевести заново»: значения не должны измениться и не должны получить новые `[ПРОВЕРИТЬ]`.

- [ ] **Step 6: Обновить `docs/steps/stage-9-enrichment.md`**:
  - в разделе 4.1 — новая стадия извлечения перед переводом (EN-пары, приоритет детерминированных значений, мягкий сбой);
  - в разделе 8 — новых переменных окружения нет (используется `TRANSLATE_PROVIDER_CHAIN`);
  - в разделе 9 — характеристики в карточке: перечисление полей, которые теперь заполняются автоматически;
  - в разделе 10 — новые тесты: `spec-shape.test.ts`, `specs-extract.test.ts`, `extract-specs.test.ts`.

- [ ] **Step 7: Коммит**

```bash
git add docs/steps/stage-9-enrichment.md
git commit -m "docs(stage-9): document spec extraction stage"
```

- [ ] **Step 8: Удалить временные скрипты** (если остались в `C:\Users\belet\AppData\Local\Temp\opencode\`): `analyze-mattel-metafields.ts`, `check-amazon-productinfo.ts`, `check-firecrawl-markdown.ts`, `check-mattel-description.ts`, `check-log-shapes.ts`, `check-youloveit-payload.ts`, `collect-spec-labels.ts`, `count-slide-images.ts`, `find-mattel-url.ts`.

---
