# Локальный LLM-фолбэк: рабочая замена облака — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Локальная модель Ollama даёт и перевод, и извлечение характеристик, когда облачный провайдер недоступен: без тихих «0 полей» и без 300-секундного обрыва длинного ответа.

**Architecture:** Два корневых дефекта чинятся точечно: `extract-specs` принимает плоский JSON от модели, а локальный провайдер отправляет запрос через собственный `undici.Agent` без потолка заголовков и получает собственный лимит попытки `TRANSLATE_LOCAL_TIMEOUT_MS`. Конфиг: `qwen2.5:14b,qwen2.5:7b`, локальная попытка 300 с, общий бюджет 600 с, прокси сайта 600 с.

**Tech Stack:** TypeScript, Next.js 16 (importer — микросервис), Bun + Vitest, zod, undici 7 (уже в зависимостях), Ollama 0.40 (OpenAI-совместимый `/v1/chat/completions`).

**Spec:** `docs/superpowers/specs/2026-11-29-local-llm-fallback-design.md`

## Global Constraints

- Новых зависимостей нет: `undici@^7.30.2` уже в `mini-services/importer/package.json`.
- Поведение при живом облаке не меняется: локальный провайдер не вызывается.
- Ошибка стадии не ломает импорт: товар остаётся с EN-данными.
- Секреты не попадают в код, тесты и транскрипт; в `.env` — только значения ключей.
- `TRANSLATE_LOCAL_TIMEOUT_MS`: целое 1..600000, опционально (не задан → `TRANSLATE_TIMEOUT_MS`).
- Значения конфига: `TRANSLATE_LOCAL_MODEL=qwen2.5:14b,qwen2.5:7b`, `TRANSLATE_LOCAL_TIMEOUT_MS=300000`, `TRANSLATE_TOTAL_TIMEOUT_MS=600000`, `IMPORTER_LONG_TIMEOUT_MS=600000`.
- Пути в командах PowerShell строятся программно: `$repo = 'E:\Project\e-com' + [char]101 + 'rce'`.
- Каждый логичный блок — отдельный коммит; сразу после коммитов — страховочный git-бандл.

## Review Focus

- Плоский JSON от модели с полем `specs` не-объектом (`{"specs": "oops"}`) → не должен падать: характеристики пустые, но без исключения.
- Модель отдала обёртку `{"specs": {...}}` → работает как раньше (регрессия старого формата).
- Локальный провайдер недоступен (Ollama выключен) → `ProviderNotConfiguredError`, а не таймаут и не падение импорта.
- Таймаут попытки локального провайдера не должен обрывать облачный: у `openai-compat` лимит остаётся `TRANSLATE_TIMEOUT_MS`.
- Две локальные модели в цепочке: ошибка первой (таймаут/HTTP) → пробуется вторая, а не «ни одна модель не сработала».

---

### Task 1: `extract-specs` принимает плоский JSON от модели

**Files:**
- Modify: `mini-services/importer/src/lib/extract-specs/index.ts:27-30` (схема ответа), `:82-93` (разбор ответа)
- Test: `mini-services/importer/tests/unit/extract-specs.test.ts`

**Interfaces:**
- Consumes: `parseModelJson(raw, label): Record<string, unknown>` (`src/lib/llm-json.ts`), `normalizeSpecs(raw: unknown): Record<string, unknown>` (`src/lib/spec-shape.ts`)
- Produces: `extractSpecs(...): Promise<{ specs: Record<string, unknown>; provider: string } | null>` — без изменения сигнатуры; `specs` теперь заполняется и для плоского ответа модели.

- [ ] **Step 1: Написать падающий тест**

В `tests/unit/extract-specs.test.ts` в блок `describe("extractSpecs")` добавить:

```ts
  it("плоский JSON от модели принимается как характеристики", async () => {
    mocks.translationChain.mockReturnValue([
      providerReturning(JSON.stringify({ dollType: "dolls", material: "Vinyl" })),
    ]);

    const result = await extractSpecs(INPUT);

    expect(result?.specs).toEqual({ dollType: "dolls", material: "Vinyl" });
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `cd mini-services/importer && bunx vitest run --project unit tests/unit/extract-specs.test.ts`
Expected: FAIL — `specs` = `{}` вместо `{ dollType, material }` (плоский JSON проглочен `.default({})`).

- [ ] **Step 3: Реализовать приём обоих форматов**

В `src/lib/extract-specs/index.ts`:

```ts
/** Ответ модели: характеристики — обёрнутые в specs или плоским объектом. */
const extractResponseSchema = z.union([
  z.object({ specs: z.record(z.string(), z.unknown()) }),
  z.record(z.string(), z.unknown()),
]);
```

и разбор ответа (строки 82-93):

```ts
      const parsed = extractResponseSchema.safeParse(
        parseModelJson(raw, "Извлечение характеристик"),
      );
      if (!parsed.success) {
        throw new ScraperError(
          `Извлечение характеристик: ответ модели не прошёл проверку (${parsed.error.issues
            .map((issue) => `${issue.path.join(".") || "ответ"}: ${issue.message}`)
            .join("; ")})`,
        );
      }

      const data = parsed.data;
      const wrapped = "specs" in data ? data.specs : undefined;
      const specs = normalizeSpecs(
        typeof wrapped === "object" && wrapped !== null && !Array.isArray(wrapped)
          ? wrapped
          : data,
      );
```

- [ ] **Step 4: Убедиться, что тест проходит и старые не сломаны**

Run: `cd mini-services/importer && bunx vitest run --project unit tests/unit/extract-specs.test.ts`
Expected: PASS (все тесты файла, включая «валидный ответ модели превращается в характеристики»).

- [ ] **Step 5: Коммит**

```bash
git add mini-services/importer/src/lib/extract-specs/index.ts mini-services/importer/tests/unit/extract-specs.test.ts
git commit -m "fix(importer): принимать плоский JSON от модели при извлечении характеристик"
```

---

### Task 2: Локальный провайдер — свой Agent и отдельный таймаут попытки

**Files:**
- Modify: `mini-services/importer/src/lib/env.ts:118-128` (новая переменная)
- Modify: `mini-services/importer/src/lib/translate/providers.ts:142-150` (опции провайдера), `:156-207` (запрос), `:214-241` (лимит попытки), `:256-267` (локальный провайдер)
- Test: `mini-services/importer/tests/unit/translate-providers.test.ts`

**Interfaces:**
- Consumes: `env` (`src/lib/env.ts`), `undici.Agent` (`{ headersTimeout: 0, bodyTimeout: 0 }`)
- Produces: `env.TRANSLATE_LOCAL_TIMEOUT_MS?: number`; `CompatProviderOptions.attemptLimit?: () => number`; `CompatProviderOptions.useLocalDispatcher?: boolean` — оба внутренние для `providers.ts`.

- [ ] **Step 1: Написать падающий тест на лимит локальной попытки**

В `tests/unit/translate-providers.test.ts`:

в мок `env` добавить `TRANSLATE_LOCAL_TIMEOUT_MS: undefined as number | undefined`, в `beforeEach` — `mocks.env.TRANSLATE_LOCAL_TIMEOUT_MS = undefined;`

в блок `describe("openai-compat-local")` добавить:

```ts
  it("лимит попытки локального провайдера — TRANSLATE_LOCAL_TIMEOUT_MS", async () => {
    const server = await MockServer.start();
    try {
      server.respond("/chat/completions", {
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ choices: [{ message: { content: "{\"nameRu\":\"Кукла\"}" } }] }),
        delayMs: 1_000,
      });
      mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat-local";
      mocks.env.TRANSLATE_LOCAL_BASE_URL = server.url;
      mocks.env.TRANSLATE_LOCAL_MODEL = "qwen2.5:14b";
      mocks.env.TRANSLATE_LOCAL_TIMEOUT_MS = 200;

      const error = await providerByName("openai-compat-local")
        .complete("system", "user")
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ScraperError);
      expect((error as Error).message).toContain("таймаут");
    } finally {
      await server.close();
    }
  });
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `cd mini-services/importer && bunx vitest run --project unit tests/unit/translate-providers.test.ts`
Expected: FAIL — запрос завершается успехом (общий лимит 5000 мс), ошибки нет.

- [ ] **Step 3: Реализовать `TRANSLATE_LOCAL_TIMEOUT_MS` и лимит попытки**

В `src/lib/env.ts` рядом с `TRANSLATE_LOCAL_MODEL`:

```ts
    // Лимит одной попытки локального провайдера: локальная модель на CPU
    // отвечает минутами, общий TRANSLATE_TIMEOUT_MS её обрезает.
    TRANSLATE_LOCAL_TIMEOUT_MS: z.coerce.number().int().positive().max(600_000).optional(),
```

В `src/lib/translate/providers.ts`:

в `CompatProviderOptions` добавить:

```ts
  /** Отдельный лимит попытки; не задан — общий TRANSLATE_TIMEOUT_MS. */
  attemptLimit?: () => number;
```

`attemptTimeout` — принять лимит:

```ts
function attemptTimeout(deadline: number | undefined, limit: number): number | null {
  if (deadline === undefined) return limit;
  const remaining = deadline - Date.now();
  if (remaining <= 0) return null;
  return Math.max(1, Math.min(limit, Math.ceil(remaining)));
}
```

в `complete()` провайдера:

```ts
        const timeoutMs = attemptTimeout(
          completeOptions?.deadline,
          options.attemptLimit?.() ?? env.TRANSLATE_TIMEOUT_MS,
        );
```

в `openaiCompatLocalProvider()`:

```ts
    attemptLimit: () => env.TRANSLATE_LOCAL_TIMEOUT_MS ?? env.TRANSLATE_TIMEOUT_MS,
```

- [ ] **Step 4: Убедиться, что тест проходит**

Run: `cd mini-services/importer && bunx vitest run --project unit tests/unit/translate-providers.test.ts`
Expected: PASS. Ошибка таймаута должна называться «таймаут» — значит в текст сетевой ошибки провайдера добавляется слово «таймаут» (см. Step 5).

- [ ] **Step 5: Написать падающий тест на Agent (снятие 300-секундного потолка)**

В `tests/unit/translate-providers.test.ts` добавить:

```ts
  it("локальный запрос идёт через собственный Agent без потолка заголовков", async () => {
    const server = await MockServer.start();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      server.respond("/chat/completions", modelResponse("{\"nameRu\":\"Кукла\"}"));
      mocks.env.TRANSLATE_PROVIDER_CHAIN = "openai-compat-local";
      mocks.env.TRANSLATE_LOCAL_BASE_URL = server.url;
      mocks.env.TRANSLATE_LOCAL_MODEL = "qwen2.5:14b";

      await providerByName("openai-compat-local").complete("system", "user");

      const init = fetchSpy.mock.calls[0]?.[1] as { dispatcher?: unknown } | undefined;
      expect(init?.dispatcher).toBeDefined();
    } finally {
      fetchSpy.mockRestore();
      await server.close();
    }
  });
```

- [ ] **Step 6: Убедиться, что тест падает**

Run: `cd mini-services/importer && bunx vitest run --project unit tests/unit/translate-providers.test.ts`
Expected: FAIL — `dispatcher` не передан.

- [ ] **Step 7: Реализовать Agent для локального провайдера**

В `src/lib/translate/providers.ts`:

```ts
import { Agent } from "undici";
```

в `CompatProviderOptions` добавить:

```ts
  /** Локальный эндпоинт: свой Agent снимает 300-секундный потолок заголовков. */
  useLocalDispatcher?: boolean;
```

в `request()` — создать Agent для локального провайдера, прочитать тело ответа и закрыть Agent в `finally` (иначе закрытие оборвёт ещё не прочитанный ответ):

```ts
    const dispatcher = options.useLocalDispatcher
      ? new Agent({ headersTimeout: 0, bodyTimeout: 0 })
      : undefined;
    try {
      const response = await fetch(`${settings.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model,
          temperature: 0,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
        ...(dispatcher ? { dispatcher } : {}),
      } as RequestInit);

      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new ScraperError(
          `${name}: HTTP ${response.status}${body ? `: ${body.slice(0, 200)}` : ""}`,
        );
      }

      const payload = (await response.json().catch(() => null)) as ChatResponse | null;
      const content = payload?.choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.trim() === "") {
        throw new ScraperError(`${name} вернул пустой ответ`);
      }
      return content;
    } catch (error) {
      if (options.connectionRefusedIsNotConfigured && errorCode(error) === "ECONNREFUSED") {
        throw new ProviderNotConfiguredError(
          `${name}: локальный сервер недоступен (соединение отклонено)`,
        );
      }
      const reason = errorCode(error) ?? (error instanceof Error ? error.message : "ошибка");
      throw new ScraperError(`${name}: сетевая ошибка (${reason})`, { cause: error });
    } finally {
      await dispatcher?.close().catch(() => {});
    }
```

Сообщение об истечении времени: `AbortSignal.timeout` даёт `DOMException` с `name = "TimeoutError"` и `code = 23` — по `code` это не отличить от прочих сетевых ошибок, поэтому таймаут определяется по `name`/`message` (в том числе в `cause`):

```ts
/** Таймаут по AbortSignal: DOMException TimeoutError (возможно, в cause). */
function isTimeout(error: unknown, depth = 0): boolean {
  if (depth > 3 || typeof error !== "object" || error === null) return false;
  const candidate = error as { name?: unknown; message?: unknown; cause?: unknown };
  if (candidate.name === "TimeoutError") return true;
  if (typeof candidate.message === "string" && /timeout|aborted/i.test(candidate.message)) {
    return true;
  }
  return isTimeout(candidate.cause, depth + 1);
}
```

и в `catch` провайдера:

```ts
      const timedOut = isTimeout(error);
      const reason = timedOut
        ? "таймаут запроса"
        : errorCode(error) ?? (error instanceof Error ? error.message : "ошибка");
      throw new ScraperError(`${name}: сетевая ошибка (${reason})`, { cause: error });
```

в `openaiCompatLocalProvider()` добавить `useLocalDispatcher: true`.

- [ ] **Step 8: Убедиться, что все тесты провайдеров проходят**

Run: `cd mini-services/importer && bunx vitest run --project unit tests/unit/translate-providers.test.ts`
Expected: PASS (включая «недоступный локальный сервер → ProviderNotConfiguredError» и «ошибка HTTP превращается в ScraperError»).

- [ ] **Step 9: Коммит**

```bash
git add mini-services/importer/src/lib/env.ts mini-services/importer/src/lib/translate/providers.ts mini-services/importer/tests/unit/translate-providers.test.ts
git commit -m "fix(importer): отдельный таймаут и dispatcher для локального провайдера перевода"
```

---

### Task 3: Конфиг и документация новой переменной

**Files:**
- Modify: `mini-services/importer/.env` (не в git) — значения запуска
- Modify: `.env` (не в git, корень репозитория) — таймаут прокси сайта
- Modify: `mini-services/importer/.env.example` (в git) — описание новой переменной
- Modify: `docs/steps/stage-9-enrichment.md` (в git) — бюджет времени и пример локальной цепочки

**Interfaces:**
- Consumes: `env.TRANSLATE_LOCAL_TIMEOUT_MS` (Task 2), `longImporterTimeoutMs()` (`src/lib/importer-client.ts`)
- Produces: согласованный конфиг стенда и документированный контракт переменной.

- [ ] **Step 1: Обновить `.env` importer'а и корневой `.env`**

`mini-services/importer/.env`:

```dotenv
TRANSLATE_LOCAL_MODEL=qwen2.5:14b,qwen2.5:7b
TRANSLATE_LOCAL_TIMEOUT_MS=300000
TRANSLATE_TOTAL_TIMEOUT_MS=600000
```

`.env` (корень):

```dotenv
IMPORTER_LONG_TIMEOUT_MS=600000
```

- [ ] **Step 2: Проверить, что env валиден**

Run: `cd mini-services/importer && bunx tsx -e "import { env } from './src/lib/env'; console.log(env.TRANSLATE_LOCAL_TIMEOUT_MS, env.TRANSLATE_TOTAL_TIMEOUT_MS, env.TRANSLATE_LOCAL_MODEL);"`
Expected: `300000 600000 qwen2.5:14b,qwen2.5:7b` (без ошибок схемы).

- [ ] **Step 3: Описать новую переменную в `.env.example`**

В `mini-services/importer/.env.example` после `TRANSLATE_LOCAL_MODEL=`:

```
# Таймаут одной попытки к локальному переводчику, мс. Локальная модель на CPU
# отвечает минутами, поэтому у неё свой лимит; не задан — TRANSLATE_TIMEOUT_MS.
TRANSLATE_LOCAL_TIMEOUT_MS=
```

- [ ] **Step 4: Обновить `docs/steps/stage-9-enrichment.md`**

В разделе про бюджет времени (строки 150-153) дописать, что у локального провайдера свой лимит попытки `TRANSLATE_LOCAL_TIMEOUT_MS`; в примере локальной цепочки (строка 293) заменить `TRANSLATE_LOCAL_MODEL=qwen2.5:7b` на `TRANSLATE_LOCAL_MODEL=qwen2.5:14b,qwen2.5:7b` и добавить строку `TRANSLATE_LOCAL_TIMEOUT_MS=300000`.

- [ ] **Step 5: Коммит (только отслеживаемые файлы)**

```bash
git add mini-services/importer/.env.example docs/steps/stage-9-enrichment.md
git commit -m "docs: описать таймаут локального переводчика и модельный фолбэк"
```

---

### Task 4: Общая проверка и живой прогон фолбэка

**Files:**
- Delete: `mini-services/importer/tmp-agent-test.mts`, `tmp-bench-local.mts`, `tmp-dispatcher-probe.mts`, `tmp-json-schema.mts`, `tmp-raw-local.mts`, `tmp-speed-local.mts` (одноразовые скрипты)

**Interfaces:**
- Consumes: всё из Tasks 1-3
- Produces: подтверждение, что фолбэк даёт характеристики и русский текст на живом товаре.

- [ ] **Step 1: Удалить временные скрипты и запустить полные проверки**

```bash
git rm --cached --ignore-unmatch mini-services/importer/tmp-*.mts   # если они были в индексе
Remove-Item mini-services/importer/tmp-agent-test.mts, mini-services/importer/tmp-bench-local.mts, mini-services/importer/tmp-dispatcher-probe.mts, mini-services/importer/tmp-json-schema.mts, mini-services/importer/tmp-raw-local.mts, mini-services/importer/tmp-speed-local.mts
bun run test:importer
bun run test:site
bun run typecheck
bun run lint:all
```
Expected: все команды — exit code 0.

- [ ] **Step 2: Поднять стенд и проверить живой фолбэк**

Поднять: Redis (WSL :6379), сайт :3000, importer :3001, воркер importer'а. Для проверки именно фолбэка временно очистить `TRANSLATE_BASE_URL` в `mini-services/importer/.env` (цепочка станет `openai-compat-local`), выполнить импорт живой ссылки YouLoveIt и дождаться завершения.

Expected: в карточке товара `translationProvider: openai-compat-local`, заполненные характеристики (не 0 полей), `nameRu` и `descriptionRu` — русский текст.

- [ ] **Step 3: Вернуть облачный провайдер в `.env`**

`TRANSLATE_BASE_URL` — обратно на `https://openrouter.ai/api/v1`.

- [ ] **Step 4: Финальный коммит и страховочный бандл**

```bash
git status --short
git log --oneline -5
git bundle create "E:\Project\e-comorce-backup-$(Get-Date -Format yyyyMMdd-HHmmss).bundle" --all
git bundle verify "E:\Project\e-comorce-backup-$(Get-Date -Format yyyyMMdd-HHmmss).bundle"
```
Expected: рабочее дерево чистое; бандл создан и `git bundle verify` → ok.
