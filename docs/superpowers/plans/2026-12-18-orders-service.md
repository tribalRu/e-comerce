# Orders-сервис Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Вынести систему заказов из сайта в независимый сервис `mini-services/orders` со своей БД, своей админкой и внутренним HMAC-API, не потеряв оформление, историю в ЛК, отзывы и Telegram-уведомления.

**Architecture:** `orders` — отдельное Next.js-приложение (порт 3002, SQLite `orders.db`, Prisma `Order/OrderItem/Counter`) с собственной админкой (вход по паролю админки, принимает и cookie `km_admin`). Сайт остаётся владельцем каталога, корзины, пользователей и Telegram: checkout валидирует корзину и вызывает orders по HMAC; ЛК и отзывы проксируют orders; смена статуса в orders best-effort уведомляет сайт через `POST /api/internal/order-notify`. Сбой orders не трогает витрину/CMS, сбой сайта не трогает админку заказов.

**Tech Stack:** Next.js App Router, TypeScript strict, Prisma + SQLite, zod, Vitest, bun.

**Spec:** `docs/superpowers/specs/2026-12-18-orders-service-design.md`

## Global Constraints

- Секреты только в env (имена в `.env.example`); значения в коде/тестах/чате не появляются.
- Внутренний API подписан тем же HMAC-контрактом, что importer↔сайт: `${ts}.${METHOD}.${pathname}${search}.${sha256(body)}`, заголовки `X-Internal-Timestamp`/`X-Internal-Signature`, окно ±60 с, тело ≤ 1 МиБ.
- Telegram soft-fail: сбой уведомления никогда не ломает заказ/статус.
- `idempotencyKey` уникален в БД orders; повтор возвращает существующий заказ.
- Один чат = один пользователь не затрагивается.
- Тесты сайта гоняют настоящие миграции на временной БД; сеть в тестах только localhost.
- Порт 3002 не публикуется наружу.

## Review Focus

1. Orders недоступен → checkout отвечает ошибкой, корзина цела, витрина/CMS живы.
2. Повтор checkout с тем же `idempotencyKey` → один заказ, не два (двойной клик/таймаут).
3. Site недоступен при смене статуса → статус сохранён, уведомление пропущено без 500.
4. Гостевой заказ (`userId = null`) → ЛК/уведомления не ломаются.
5. Отзыв можно оставить только о купленном товаре (проверка идёт через orders).
6. Миграция заказов: id/номера сохраняются, `Counter` = максимум номера, повторный запуск не дублирует.

---

### Task 1: Каркас `mini-services/orders`

**Files:** Create `mini-services/orders/{package.json,tsconfig.json,next.config.ts,eslint.config.mjs,.env.example,prisma/schema.prisma,src/lib/db.ts,src/app/layout.tsx,src/app/page.tsx,src/app/api/health/route.ts}`; root `bun install --linker=hoisted`.

**Interfaces:** Produces Prisma models `Order`, `OrderItem`, `Counter`, `db` (`@/lib/db`), порт 3002.

- [ ] package.json по образцу importer (`dev/start -H 127.0.0.1 -p 3002`, `db:generate`, `db:migrate`, `test`), workspace `mini-services/*` подхватит сам.
- [ ] `bun install --linker=hoisted` в корне.
- [ ] prisma schema: `Order` (как на сайте, без связей с User/Product, + `idempotencyKey String? @unique`, `cartId String`), `OrderItem` (без relation на Product), `Counter`; generator с собственным output `../src/generated/prisma`.
- [ ] `bunx prisma migrate dev --name init` в `mini-services/orders`.
- [ ] health-роут `{ ok: true }`; `bun run dev` поднимается на 3002.
- [ ] Коммит.

### Task 2: Внутренний API orders + нумерация

**Files:** Create `mini-services/orders/src/lib/{internal-auth.ts,access-control.ts,order-number.ts,orders.ts}`, `src/app/api/internal/orders/route.ts`, `src/app/api/internal/orders/purchased/route.ts`, `mini-services/orders/tests/{setup.ts,unit/order-number.test.ts,unit/internal-orders.test.ts}`, `vitest.config.ts`.

**Interfaces:** Produces `nextOrderNumber(tx)`, `formatOrderNumber(n)`, HMAC-проверку `readInternalBody(request)`, HTTP: `POST /api/internal/orders` `{ idempotencyKey, userId?, customerName, phone, email?, address?, pointId?, delivery, payment, comment?, total, items[] }` → `{ order }`; `GET /api/internal/orders?userId=&take=` → `{ orders }`; `GET /api/internal/orders/purchased?userId=` → `{ productIds }`.

- [ ] RED: тест нумерации (перенос из сайта) и тест API: подпись верна → 200; повтор с тем же ключом → тот же id; неверная подпись → 401; `sum(items) != total` → 400; purchased отдаёт уникальные productId.
- [ ] Копировать `internal-auth.ts`/`access-control.ts` с сайта (контракт обязан совпадать).
- [ ] `order-number.ts` перенести с сайта (тип tx из локального клиента).
- [ ] Реализовать роуты: idempotency через `findUnique({ idempotencyKey })` до транзакции и `@unique` как страховку; транзакция `nextOrderNumber + create`.
- [ ] GREEN: `bun run test` в `mini-services/orders`.
- [ ] Коммит.

### Task 3: Админка orders

**Files:** Create `mini-services/orders/src/lib/admin-auth.ts` (копия сайта), `src/app/api/admin/{login,logout,session}/route.ts`, `src/app/api/admin/orders/route.ts`, `src/app/api/admin/orders/[id]/route.ts`, `src/app/api/admin/orders/[id]/notify.ts` (внутри роута), `src/app/page.tsx` (UI), `src/lib/site-client.ts`, `tests/unit/admin-orders.test.ts`.

**Interfaces:** Produces HTTP админки: login/logout/session; `GET /api/admin/orders?status=&q=&count=1`; `PATCH /api/admin/orders/[id] { status }`; `notifySiteOrderStatus({ userId, number, total, status, items })` (best-effort HMAC POST в `${SITE_INTERNAL_URL}/api/internal/order-notify`).

- [ ] RED: тест админского API: без cookie → 401; с cookie → список; PATCH меняет статус; notify при недоступном сайте не бросает и не ломает ответ.
- [ ] Скопировать `admin-auth.ts`/`access-control.ts`; login по `ADMIN_PASSWORD`, cookie `km_admin`.
- [ ] Перенести GET/PATCH логику (включая поиск в JS и z.enum статусов) из сайта; на смене статуса вызвать notify.
- [ ] `page.tsx`: простая админка в стиле importer (инлайн-стили): форма входа, таблица, фильтр, поиск, панель деталей, селект статуса. Без Tailwind.
- [ ] GREEN + `bun run typecheck`.
- [ ] Коммит.

### Task 4: Сайт — checkout через orders

**Files:** Create `src/lib/orders-client.ts`; Modify `src/app/api/orders/route.ts`, `src/components/shop/checkout-dialog.tsx`; Test `tests/site/orders-checkout.test.ts` (фейковый orders на 127.0.0.1).

**Interfaces:** Produces `createOrderInOrders(input): Promise<{ id, number, total, createdAt }>` (бросает `OrdersUnavailableError` при сбое), `idempotencyKey` в теле checkout.

- [ ] RED: фейковый orders-сервер; POST /api/orders → заказ создаётся в orders, корзина очищена; orders отвечает 500/недоступен → 502, корзина цела.
- [ ] `orders-client.ts`: подпись как в `importer-client.ts`, `ORDERS_URL`, таймаут 10 с.
- [ ] В checkout-dialog: `idempotencyKey` в ref, новый ключ после успеха.
- [ ] В POST /api/orders: убрать `db.order.create`/номер, вызвать orders, потом очистка корзины и уведомления.
- [ ] GREEN: `bun run test:site -- tests/site/orders-checkout.test.ts tests/site/orders-shipper.test.ts` (orders-shipper переписать под фейковый orders).
- [ ] Коммит.

### Task 5: Сайт — ЛК и отзывы через orders

**Files:** Modify `src/app/api/account/orders/route.ts`, `src/app/api/account/reviews/route.ts`; Tests `tests/site/account-orders-proxy.test.ts`, обновить `tests/site/reviews-api.test.ts`.

**Interfaces:** Consumes orders API из Tasks 2. Produces прокси истории (`{ orders }` того же вида, что сейчас) и purchased-проверку отзывов.

- [ ] RED: ЛК-история берётся из orders (фейковый сервер) и не читает `db.order`; отзыв о некупленном товаре → 403 (даже если заказа нет в site-БД); orders недоступен → 502 с понятным текстом.
- [ ] Переписать account/orders на прокси; reviews GET/POST: productIds из orders, остальное из site-БД.
- [ ] GREEN: site-тесты.
- [ ] Коммит.

### Task 6: Сайт — order-notify и удаление админки заказов

**Files:** Create `src/app/api/internal/order-notify/route.ts`, `tests/site/order-notify.test.ts`; Delete `src/app/api/admin/orders/**`, `src/components/shop/admin/orders-tab.tsx`, `tests/site/orders-admin-api.test.ts`, `tests/site/order-numbers.test.ts` (переезжает в orders); Modify `src/components/shop/admin/admin-panel.tsx` (убрать вкладку, бейдж, loader).

**Interfaces:** Produces `POST /api/internal/order-notify` (HMAC): `{ userId?, number, total, status, items: [{ name, quantity, image }] }` → `{ ok: true, notified: boolean }`; всегда 200 при валидной подписи, Telegram soft-fail.

- [ ] RED: подпись неверна → 401; верна → 200 и уведомление уходит (бот не настроен → `notified: false`, но не 500).
- [ ] Реализовать роут через `readInternalBody` + zod; вызвать `notifyCustomerOrderStatus`.
- [ ] Удалить админку заказов с сайта (API, вкладка, бейдж, тесты; нумерационные тесты перенесены в Task 2).
- [ ] GREEN: site-тесты + typecheck (битых импортов нет).
- [ ] Коммит.

### Task 7: Миграция данных

**Files:** Create `scripts/move-orders.ts`; Test/self-check: режим `--dry-run` + временные БД в `tests/site/move-orders.test.ts`.

**Interfaces:** Produces CLI `bun scripts/move-orders.ts [--dry-run]` (читает `DATABASE_URL`, пишет `ORDERS_DATABASE_URL`).

- [ ] RED: тест на временных БД: старый заказ с id/номером переносится, `Counter = max(номер)`, повторный запуск не дублирует, dry-run ничего не пишет.
- [ ] Скрипт на `bun:sqlite`: читает `Order`/`OrderItem`, вставляет с теми же id, обновляет `Counter` максимумом.
- [ ] GREEN.
- [ ] Коммит.

### Task 8: Env, деплой-документация, финал

**Files:** Modify `.env.example` (сайт: `ORDERS_URL`), create `mini-services/orders/.env.example`, `docs/production-deploy.md` (orders.env, юнит `catalog-orders`, порядок миграции и переключения, LAN-доступ к 3002).

- [ ] Добавить имена переменных и юнит; описать порядок деплоя: остановка сайта → migrate сайта (drop моделей) → перенос заказов → запуск orders → запуск сайта.
- [ ] Финальная проверка: `bun run typecheck`, `bun run test:site`, `cd mini-services/orders && bun run test`, `bun run lint`.
- [ ] Коммит.
