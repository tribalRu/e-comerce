# Политика доступа к админке (env + белый список IP) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Убрать жёсткую привязку админки к Cloudflare: решение «пускать админку или нет» принимают переменные окружения `ADMIN_EXTERNAL_ACCESS` и `ADMIN_TRUSTED_IPS`, а не код.

**Architecture:** Один модуль `src/lib/access-control.ts` (переименованный `public-edge.ts`, файл ещё не закоммичен) содержит: определение публичного периметра (без изменений), определение IP клиента, разбор белого списка и итоговое решение `isAdminAllowed(request)`. Все админ-маршруты спрашивают только это решение; пароль, CSRF и лимит входа не меняются. Внутренний API каталога (`/api/internal/catalog/*`) остаётся «LAN + HMAC» и правилом админки не открывается.

**Tech Stack:** Next.js 16 (App Router, route handlers), TypeScript strict, Vitest, zod не нужен (env — простые строки).

**Spec:** этот документ; дизайн утверждён владельцем в переписке 2026-12-02 (вариант A: env-политика + белый список IP).

## Global Constraints

- `ADMIN_EXTERNAL_ACCESS` — `block` (по умолчанию) | `allow`. Значение по умолчанию обязано сохранять текущее поведение: снаружи админки нет.
- `ADMIN_TRUSTED_IPS` — список IP или CIDR через запятую (по умолчанию пусто). Адреса из списка получают админку независимо от режима.
- Пароль, CSRF (Origin) и лимит 5 попыток входа/мин остаются в силе при любом режиме.
- Внутренний API каталога `/api/internal/catalog/*` правилом админки **не** открывается: он остаётся LAN-only + HMAC.
- Секреты не печатать в логах, ответах и транскрипте.
- Никаких новых зависимостей.
- Коммит обязателен после зелёных тестов; затем push в `github/main` и пересборка страховочного бандла.
- Правило WAN «443/80 только с IP Cloudflare» — предусловие, при котором белый список доверенных IP становится настоящей границей; до его включения это удобство, а не защита (заголовки прокси подделываются).

## Review Focus

- Подделка `CF-Connecting-IP` / `X-Forwarded-For` из интернета: пока origin открыт всему интернету, доверенный IP можно выдумать. Поведение: админка снаружи не появляется, но форма входа может показаться — предупреждение обязано быть в коде и в `docs/security.md`.
- `ADMIN_EXTERNAL_ACCESS=allow` не должен открывать внутренний API каталога.
- Границы CIDR: `203.0.113.0/24` не должен совпадать с `203.0.113.255` вне сети и должен совпадать с `203.0.113.55`.
- LAN-доступ по IP-адресу без CF-заголовков должен остаться рабочим (сейчас это рабочий сценарий владельца).
- IPv4-mapped IPv6 (`::ffff:192.168.1.15`) должен считаться приватным адресом.
- Неверный/пустой `ADMIN_TRUSTED_IPS` не должен ломать разбор (пустые элементы, пробелы, мусор).

---

### Task 1: Модуль политики доступа

**Files:**
- Create: `src/lib/access-control.ts` (переименование из `src/lib/public-edge.ts` — файл новый, в истории не закоммичен)
- Test: `tests/site/access-control.test.ts` (переименование из `tests/site/public-edge.test.ts`)

**Interfaces:**
- Consumes: `Request` (заголовки `cf-connecting-ip`, `x-real-ip`, `x-forwarded-for`, `host`, `x-forwarded-host`).
- Produces:
  - `isPublicEdgeRequest(request: Request): boolean` — признак публичного периметра (без изменений поведения).
  - `publicEdgeNotFound(): NextResponse` — 404 `{error:"Не найдено"}` с `cache-control: no-store`.
  - `clientIp(request: Request): string | null` — IP клиента: `cf-connecting-ip` → `x-real-ip` → первый элемент `x-forwarded-for` → `null`.
  - `isTrustedIp(request: Request): boolean` — IP клиента найден в `ADMIN_TRUSTED_IPS` (точное совпадение или IPv4-CIDR).
  - `isAdminAllowed(request: Request): boolean` — итоговое решение админ-периметра.
  - `ADMIN_EXTERNAL_ACCESS_ENV = "ADMIN_EXTERNAL_ACCESS"`, `ADMIN_TRUSTED_IPS_ENV = "ADMIN_TRUSTED_IPS"`.

- [ ] **Step 1: Написать падающие тесты**

Тесты в `tests/site/access-control.test.ts`:

```ts
// точный IP и CIDR из белого списка
it("ADMIN_TRUSTED_IPS: точный IP клиента → доверенный", ...)
it("ADMIN_TRUSTED_IPS: IPv4-CIDR → доверенный", ...)
it("ADMIN_TRUSTED_IPS: адрес вне CIDR → не доверенный", ...)
it("ADMIN_TRUSTED_IPS: пустое значение → никто не доверенный", ...)
// режим доступа
it("ADMIN_EXTERNAL_ACCESS=allow: внешний запрос → разрешён", ...)
it("по умолчанию (block): внешний запрос → запрещён", ...)
it("внутренний API каталога остаётся закрытым при ADMIN_EXTERNAL_ACCESS=allow", ...)
```

Проверки делаются через реальные route handlers (`/api/admin/session`, `/api/internal/catalog/lookup`), чтобы политика проверялась в том же коде, что и в проде.

- [ ] **Step 2: Прогнать тесты и убедиться, что они падают**

Run: `bun run test:site access-control`
Expected: FAIL — функции `isAdminAllowed`/`isTrustedIp` ещё нет, а режим `allow` сейчас даёт 404.

- [ ] **Step 3: Реализовать модуль**

В `src/lib/access-control.ts`:

- `isPublicEdgeRequest` — текущая логика без изменений (CF-заголовок, публичный Host, публичный IP последнего участника `x-forwarded-for`).
- `clientIp(request)` — `cf-connecting-ip` → `x-real-ip` → первый элемент `x-forwarded-for`; обрезать пробелы, `null` если ничего нет.
- Разбор `ADMIN_TRUSTED_IPS`: строка через запятую, trim, пустые элементы отбросить; элемент с `/` — IPv4-CIDR (сравнение по битам префикса), без `/` — точное совпадение строки.
- `isAdminAllowed(request)`:
  1. `ADMIN_EXTERNAL_ACCESS` (trim, lower-case) === `"allow"` → `true`;
  2. `isTrustedIp(request)` → `true`;
  3. иначе → `!isPublicEdgeRequest(request)`.
- Нормализация адресов: `::ffff:`-префикс отбрасывать, `::1` и `fc`/`fd` — приватные.
- Комментарий в коде: белый список доверенных IP опирается на заголовки прокси и становится границей только после WAN-правила «443 только с IP Cloudflare».

- [ ] **Step 4: Прогнать тесты**

Run: `bun run test:site access-control`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add src/lib/access-control.ts tests/site/access-control.test.ts
git commit -m "feat(security): настраиваемая политика доступа к админке (env + белый список IP)"
```

---

### Task 2: Подключение политики к админ-маршрутам

**Files:**
- Modify: `src/lib/admin-auth.ts` (`isAdminRequest`, `requireAdmin`)
- Modify: `src/app/api/admin/login/route.ts`
- Modify: `src/app/api/admin/session/route.ts`
- Modify: `src/app/api/images/route.ts`
- Modify: `src/app/api/spec-options/route.ts`
- Modify: `src/lib/internal-auth.ts` (без изменения логики; только переименование импорта)

**Interfaces:**
- Consumes: `isAdminAllowed(request)` из `src/lib/access-control.ts`.
- Produces: прежние сигнатуры `isAdminRequest(request)`, `requireAdmin(request)`, `POST /api/admin/login`, `GET /api/admin/session`, `GET /api/images`, `GET /api/spec-options` — без изменений.

- [ ] **Step 1: Написать падающие тесты**

В `tests/site/access-control.test.ts` (или `tests/site/admin-auth.test.ts`):

```ts
it("ADMIN_EXTERNAL_ACCESS=allow: GET /api/admin/session → 200 {admin:false}", ...)
it("ADMIN_EXTERNAL_ACCESS=allow: POST /api/admin/login с неверным паролем → 401 (не 404)", ...)
it("ADMIN_EXTERNAL_ACCESS=allow: GET /api/images без cookie → 401", ...)
it("ADMIN_EXTERNAL_ACCESS=allow: POST /api/products без cookie → 401 (не 404)", ...)
it("внутренний API каталога при ADMIN_EXTERNAL_ACCESS=allow → 404", ...)
```

- [ ] **Step 2: Прогнать и убедиться, что падают**

Run: `bun run test:site access-control`
Expected: FAIL — маршруты всё ещё проверяют `isPublicEdgeRequest` и отдают 404.

- [ ] **Step 3: Переключить маршруты на `isAdminAllowed`**

- `src/lib/admin-auth.ts`: `isAdminRequest` → `if (!isAdminAllowed(request)) return false;`; `requireAdmin` → `if (!isAdminAllowed(request)) return publicEdgeNotFound();`. Убрать собственную реализацию `getClientIp` и использовать общий `clientIp` из `src/lib/access-control.ts` (единый источник IP для лимита входа и белого списка).
- `src/app/api/admin/login/route.ts`, `src/app/api/admin/session/route.ts`, `src/app/api/images/route.ts`, `src/app/api/spec-options/route.ts`: заменить `isPublicEdgeRequest(request)` на `!isAdminAllowed(request)`, вернуть `publicEdgeNotFound()`.
- `src/lib/internal-auth.ts`: оставить `isPublicEdgeRequest` (внутренний API не открывается правилом админки), обновить имя импорта.

- [ ] **Step 4: Прогнать тесты сайта целиком**

Run: `bun run test:site`
Expected: PASS (сейчас 265 тестов в 19 файлах; + новые кейсы).

- [ ] **Step 5: Коммит**

```bash
git add src/lib/admin-auth.ts src/app/api/admin/login/route.ts src/app/api/admin/session/route.ts src/app/api/images/route.ts src/app/api/spec-options/route.ts src/lib/internal-auth.ts tests/site/access-control.test.ts
git commit -m "feat(security): админ-маршруты следуют политике доступа, а не Cloudflare"
```

---

### Task 3: Документация и проверка качества

**Files:**
- Modify: `docs/security.md` (§3 «Приложение», §7 «Известные ограничения»)
- Modify: `docs/production-deploy.md` (таблица env сайта)

**Interfaces:**
- Consumes: имена `ADMIN_EXTERNAL_ACCESS`, `ADMIN_TRUSTED_IPS`, `PUBLIC_HOSTNAMES`.
- Produces: документация без новых артефактов в коде.

- [ ] **Step 1: Обновить `docs/security.md`**

В §3 добавить таблицу переменных `ADMIN_EXTERNAL_ACCESS` / `ADMIN_TRUSTED_IPS` с примерами и правилом порядка; в §7 — предупреждение, что белый список IP опирается на заголовки прокси и становится границей только после WAN-правила «443 только с IP Cloudflare» (§2.1).

- [ ] **Step 2: Обновить `docs/production-deploy.md`**

В таблицу env сайта (§3.1) добавить строки `ADMIN_EXTERNAL_ACCESS` (по умолчанию `block`) и `ADMIN_TRUSTED_IPS` (по умолчанию пусто) с пояснением, что менять их нужно в `/etc/catalog/site.env` и перезапускать `catalog-site`.

- [ ] **Step 3: Прогнать проверки качества**

Run: `bun run typecheck`, `bun run lint:all`, `bun run test:site`
Expected: все команды — без ошибок.

- [ ] **Step 4: Коммит**

```bash
git add docs/security.md docs/production-deploy.md
git commit -m "docs(security): env-политика доступа к админке и белый список IP"
```

---

### Task 4: Публикация и проверка на сервере

**Files:**
- Изменяемых файлов нет — только команды git/systemd.

**Interfaces:**
- Consumes: коммиты Task 1–3 в `github/main`.
- Produces: запущенная на Debian-сервере новая версия сайта.

- [ ] **Step 1: Запушить в GitHub**

Run: `git push github main`
Expected: `github/main` указывает на последний локальный коммит.

- [ ] **Step 2: Пересобрать страховочный бандл**

Run: `git bundle create <путь-к-bundle> --all` (путь бандла взять из предыдущих запусков, не печатать секреты), затем `git bundle verify <путь-к-bundle>`.
Expected: бандл валиден и содержит `github/main`.

- [ ] **Step 3: Задеплоить на Debian-сервер**

На сервере (SSH от `catalog-ops`): `git -C /opt/catalog pull --ff-only`, затем сборка на сервере (`bun run build` в корне и в `mini-services/importer`), затем `systemctl restart catalog-site catalog-importer catalog-worker`, затем `systemctl is-active` для всех трёх юнитов.
Expected: все три юнита `active`, в логах нет ошибок.

- [ ] **Step 4: Проверить снаружи**

С внешнего интернета:
- `https://zetashop.top/?admin=1` → витрина без формы входа;
- `GET /api/admin/session` → 404;
- `POST /api/internal/catalog/lookup` → 404;
- обычные страницы, фото и `/api/products` → 200.
Из LAN: `http://<ip-сервера>:3000/api/admin/session` → 200 `{admin:false}`.

- [ ] **Step 5: Проверить, что режим `allow` включается только решением владельца**

Значения по умолчанию на сервере не меняем: `ADMIN_EXTERNAL_ACCESS` не задаётся → `block`, `ADMIN_TRUSTED_IPS` пуст. Владельцу сообщаем, где и как их задать.
