# План: описание с toybytoy.com в карточку товара

Дата: 2026-11-29 · Статус: к исполнению · Дизайн: `docs/superpowers/specs/2026-11-29-toybytoy-description-design.md`

## Цель

В карточке товара — поле «Ссылка на статью toybytoy» + кнопка «Взять описание».
Клик: importer тянет статью обычным `fetch`, разбирает HTML, сайт записывает
русский текст в `description`. LLM не участвует.

## Границы

- Только `https://www.toybytoy.com/doll/…`.
- Текст ≤ 2000 символов (лимит админской формы), обрезка по границе абзаца.
- Из статьи берём заголовок и текст. Не берём: фото, характеристики, цену
  (строка «Цена: …» из статьи отбрасывается), «читайте также», рейтинг,
  комментарии, служебные блоки.
- Имя товара, бренд, `sourceDescription` (EN-оригинал), `translatedAt` не меняем.
- Автоподбор статьи по названию, поиск по `/search/`, новый источник импорта —
  не делаем (решение владельца: вариант A).

## Проверка (общая для всех задач)

```powershell
cd E:\Project; $repo = 'E:\Project\e-com' + [char]101 + 'rce'; Push-Location $repo
bun run test:importer
bun run test:site
bun run typecheck
bun run lint:all
Pop-Location
```

После каждой задачи — коммит; после всех — страховочный бандл:

```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
git -C $repo bundle create "E:\Project\e-comerce-backup-$stamp.bundle" --all
git -C $repo bundle verify "E:\Project\e-comerce-backup-$stamp.bundle"
```

---

## Задача 0. Замечания ревьюера диапазона `8ad2b1b..608cc9a`

Ревьюер вердикт: «Диапазон готов», блокирующих дефектов нет, две находки.

### 0.1 Пустой `TRANSLATE_LOCAL_TIMEOUT_MS=` в шаблоне валит старт importer'а

`mini-services/importer/.env.example:147` — строка с пустым значением попадает в
`.env` через `process.loadEnvFile` → `z.coerce.number()` → `0` → `.positive()` →
исключение при старте процесса.

Правка: закомментировать строку (как `STUB_IMAGE_BASE_URL` на строке 157).

```diff
-TRANSLATE_LOCAL_TIMEOUT_MS=
+# TRANSLATE_LOCAL_TIMEOUT_MS=
```

Коммит: `fix(importer): пустой TRANSLATE_LOCAL_TIMEOUT_MS в шаблоне не должен валить старт`

### 0.2 Три незакреплённые тестами поведения

- `extract-specs`: `{"specs":"oops"}` → пустые характеристики, без исключения.
- облачный `openai-compat` уважает `TRANSLATE_TIMEOUT_MS`.
- локальный провайдер с двумя моделями: `m1` → HTTP 500, `m2` → OK (фолбэк).

Файлы: `mini-services/importer/tests/unit/extract-specs.test.ts`,
`mini-services/importer/tests/unit/translate-providers.test.ts` — дописать
по одному `it` в существующие `describe`, новых файлов не заводить.

Коммит: `test(importer): закрепить разбор ответа модели и фолбэк локального переводчика`

---

## Задача 1. Парсер статьи toybytoy (импортер)

### 1.1 Фикстура

`mini-services/importer/tests/fixtures/toybytoy/barbie-atelier-1.html` — фрагмент
живой статьи `https://www.toybytoy.com/doll/High-Fashion-collector-Barbie-Atelier-1`
(вырезать `<main>…</main>`, ~15–25 КБ). Одноразовый скрипт скачивания — в
`C:\Users\belet\AppData\Local\Temp\opencode`, после сохранения удалить.

### 1.2 Модуль

`mini-services/importer/src/lib/scrapers/toybytoy.ts` (новый):

```ts
import { InvalidScrapedDataError, ScraperError } from "./base";
import { httpRequest } from "./http";

/** Статьи о куклах живут только на /doll/… — другой путь не статья о кукле. */
const TOYBYTOY_HOST = "www.toybytoy.com";
const TOYBYTOY_ARTICLE_PREFIX = "/doll/";
/** Лимит описания в админке сайта — 2000 символов. */
export const MAX_ARTICLE_DESCRIPTION_LENGTH = 2000;
/** Таймаут одной попытки: обычный запрос к сайту отвечает за секунды. */
const FETCH_TIMEOUT_MS = 30_000;

export interface ToybytoyArticle {
  title: string;
  description: string;
}

/** Ссылка на статью toybytoy: только https + www.toybytoy.com + /doll/… */
export function isToybytoyArticleUrl(raw: string): boolean { /* ... */ }

/** Разбор HTML статьи: заголовок + текст абзацев. Чистая функция. */
export function parseToybytoyPage(html: string): ToybytoyArticle { /* ... */ }

/** Загрузка и разбор статьи: одна попытка + ретрай на 5xx/таймаут. */
export async function fetchToybytoyArticle(url: string): Promise<ToybytoyArticle> { /* ... */ }
```

Детали реализации:

- `parseToybytoyPage`:
  1. взять содержимое `<main>…</main>` (если нет — весь HTML);
  2. обрезать по первому из маркеров: `read-also-scrolled__items`,
     `article-rating__container`, `article-comments__container`;
  3. заголовок — текст `<h1>` внутри обрезанного фрагмента; запасной вариант —
     `<title>` страницы;
  4. абзацы — все `<p>…</p>`, кроме `<p class="block-published__container">`
     (служебная строка публикации);
  5. из абзаца вырезать `<picture>…</picture>`, `<img>`, заменить `<br>` на
     пробел, снять прочие теги, разжать HTML-энтити (`&nbsp; & "
     &laquo; &raquo; &ndash; &mdash; &hellip; &rsquo; …` + числовые `&#NNN;` /
     `&#xHH;`), схлопнуть пробелы;
  6. отбросить абзац, начинающийся с «Цена:» (цена статьи нам не нужна);
  7. склеить абзацы пустой строкой `\n\n`;
  8. пустой текст → `InvalidScrapedDataError("toybytoy: в статье нет текста")`;
  9. обрезать до 2000 символов по границе абзаца (если первый абзац длиннее
     лимита — обрезать по символам).
- `fetchToybytoyArticle`:
  - `httpRequest(url, { provider: "toybytoy", timeoutMs: 30_000, headers: { "user-agent": IMAGE_USER_AGENT, "accept-language": "ru,en;q=0.8" }, inspectResponse })`;
  - `inspectResponse`: 404 или 422 → `InvalidScrapedDataError("Статья toybytoy не найдена")`;
  - 5xx и сетевые ошибки (обычный `ScraperError`) → одна повторная попытка;
  - `InvalidScrapedDataError` не повторяем.
- `IMAGE_USER_AGENT` взять из `mini-services/importer/src/lib/images/downloader.ts`
  (не заводить свой User-Agent).

### 1.3 Тест

`mini-services/importer/tests/unit/scrapers/toybytoy.test.ts` (новый):

- на фикстуре: заголовок содержит «Barbie Atelier», текст содержит
  «Ростом 14,5 дюймов», не содержит «/file/» (фото), «Читайте также» и «Цена: 300»;
- обрезка > 2000 символов по границе абзаца (длина ≤ 2000, последний абзац целый);
- пустой HTML → `InvalidScrapedDataError`;
- `isToybytoyArticleUrl`: другой хост, `http://`, путь не `/doll/` → `false`.

Коммит: `feat(importer): парсер статей toybytoy`

---

## Задача 2. Эндпоинт importer'а `POST /api/toybytoy`

### 2.1 Маршрут

`mini-services/importer/src/app/api/toybytoy/route.ts` (новый) — по образцу
`src/app/api/translate/route.ts`:

- `readSignedBody(request)` → без подписи 401;
- тело `{ url }` (`z.object({ url: z.string().trim().min(1).max(2048) }).strict()`),
  мусор → `ValidationError` → 400;
- `fetchToybytoyArticle(url)`;
- ответ 200 `{ title, description }`, `cache-control: no-store`;
- ошибки — через `errorResponse(error)` (как в соседних маршрутах).

### 2.2 Тест

`mini-services/importer/tests/integration/toybytoy-api.test.ts` (новый):

- `vi.mock("../../src/lib/scrapers/toybytoy")` — подмена `fetchToybytoyArticle`
  на заглушку, возвращающую `{ title, description }` из фикстуры;
- подписанный запрос → 200 и `{ title, description }`;
- без подписи → 401;
- невалидное тело → 400.

Коммит: `feat(importer): эндпоинт получения описания статьи toybytoy`

---

## Задача 3. Маршрут сайта `POST /api/products/[id]/toybytoy`

### 3.1 Маршрут

`src/app/api/products/[id]/toybytoy/route.ts` (новый) — по образцу
`src/app/api/products/[id]/translate/route.ts`:

- `requireAdmin(request)` → без админской сессии отказ;
- `id` — положительное целое, иначе 400; товар не найден → 404;
- тело — `readProxyJsonBody(request)` (хелпер из `src/app/api/importer/_shared.ts`),
  `{ url }` обязателен;
- вызов importer'а: `importerRequest("POST", "/api/toybytoy", { url }, { timeoutMs: longImporterTimeoutMs() })`
  — запрос к внешнему сайту дольше 5 с, поэтому длинный таймаут;
- ответ importer'а без текста → 502 `TOYBYTOY_EMPTY`; текст > 2000 → 502 `TOYBYTOY_TOO_LONG`;
- запись: `db.product.update({ data: { description } })` — только описание;
- ответ 200 `{ ok: true, title }` — заголовок статьи для уведомления.

### 3.2 Фейковый importer

`tests/site/helpers/fake-importer.ts`: маршрут `POST /api/toybytoy` →
`{ title, description }`; setter `setToybytoyResult(body, { status, delayMs })`
по образцу `setTranslateResult`.

### 3.3 Тест

`tests/site/product-toybytoy.test.ts` (новый, по образцу
`tests/site/product-translate.test.ts`):

- без админской cookie → отказ (401/403);
- успех: описание товара в БД = текст статьи; `name`, `sourceDescription`,
  `translatedAt` не изменились;
- невалидный URL (не toybytoy) → 400;
- ошибка importer'а (500) → 502.

Коммит: `feat(site): маршрут взятия описания с toybytoy`

---

## Задача 4. Админка: поле и кнопка

`src/components/shop/admin/product-edit-page.tsx`:

- состояния: `toybytoyUrl` (string), `takingToybytoy` (boolean);
- `handleTakeToybytoy()` — POST `/api/products/${editId}/toybytoy` с `{ url }`;
  при успехе — тост с заголовком статьи, `await loadProduct()`, `onSaved()`;
  при ошибке — тост с сообщением сервера (`variant: "destructive"`);
- блок в карточке «Импорт», после блока перевода: `Label` + `Input` (placeholder
  `https://www.toybytoy.com/doll/…`) + `Button` «Взять описание»;
  кнопка заблокирована при `dirty`, при пустой ссылке и во время запроса;
  подсказка: «Заменит описание карточки текстом статьи. Название, цена и фото
  не изменятся».

Заметка в `docs/steps/stage-9-enrichment.md` — короткий абзац: ручной перенос
описания с toybytoy по ссылке.

Коммит: `feat(admin): кнопка взятия описания с toybytoy`

---

## Задача 5. Итоговая проверка и живой прогон

1. `bun run test:importer` (597+ тестов), `bun run test:site` (145+),
   `bun run typecheck`, `bun run lint:all` — всё зелёное.
2. Живой прогон: importer dev на :3001 и сайт на :3000 подняты;
   `POST http://127.0.0.1:3000/api/products/17/toybytoy` с админской cookie и
   ссылкой на статью второй куклы Barbie Atelier (slug уточнить по ссылке
   «Вторая кукла: статья» в первой статье) → в БД описание на русском,
   без «Цена:», ≤ 2000 символов.
3. Удалить временные скрипты из `C:\Users\belet\AppData\Local\Temp\opencode`
   (`toybytoy-*.mts`, `live-fallback*.mts`).
4. Обновить ledger `.superpowers/sdd/2026-11-29-local-llm-fallback/progress.md`
   (не в git).
5. Бандл: `git bundle create … --all` + `git bundle verify` (страховка).

## Что осталось за рамками

- Автоподбор статьи по названию товара (нужен индекс-краул сайта).
- Перенос фото/характеристик/цены с toybytoy.
- Кэш запрошенных статей (кнопка нажимается редко).
