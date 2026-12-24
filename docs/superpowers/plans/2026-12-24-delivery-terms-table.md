# Справочник сроков доставки Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Хранить сроки доставки по областям/городам и ТК, уточнять их по доставленным заказам, сохранять снимок срока и `deliveredAt` в заказе, показывать срок гостю по индексу/городу и дать ручной справочник в админке orders.

**Architecture:** Новая таблица `DeliveryTerm` в БД orders; `Order.deliveryInfo` + `Order.deliveredAt`; публичный прокси сайта `/api/delivery-term` и подписанный внутренний lookup orders; страница `/delivery-terms` в админке orders по образцу `banks`.

**Tech Stack:** Next.js App Router, Prisma (SQLite, orders), zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-delivery-terms-table-design.md`

## Global Constraints

- Сроки ТК: `post | yandex | ozon`; дни — целое `0..365`.
- Авто-уточнение не перезаписывает `manual`-строки; сбой уточнения не ломает смену статуса.
- Справочник меняется только в БД orders; сайт читает его через подписанный внутренний API.
- Фолбэк для адреса без известной даты — `"После оформления заказа"` (в `RUSSIA_DELIVERY_FALLBACK`).
- Все внешние входы валидируются zod; TypeScript strict; существующие тесты не ломаем.

## Review Focus

- `deliveredAt` ставится только при переходе в `delivered`, не перезаписывается повторным PATCH и очищается при выходе из статуса.
- Ручная строка справочника не меняется автопересчётом; повторный доставленный заказ обновляет среднее `auto`.
- Индекс без истории заказов/без ключа Геокодера не роняет lookup: `found: false` → «После оформления заказа».
- Ручной адрес ТК с пустым `deliveryInfo` сохраняет найденный справочный срок; существующий срок виджета не затирается.
- Заказ с пустым адресом/самовывозом не создаёт строку справочника и не падает.

---

### Task 1: Схема и миграция orders

**Files:** `mini-services/orders/prisma/schema.prisma`, новая миграция в `mini-services/orders/prisma/migrations/`.

- [ ] Добавить `DeliveryTerm` (`id`, `carrier`, `region`, `city`, `days`, `source`, `samples`, `createdAt`, `updatedAt`, `@@unique([carrier, region, city])`, `@@index([carrier, city])`).
- [ ] Добавить `Order.deliveryInfo String @default("")`, `Order.deliveredAt DateTime?`.
- [ ] Создать миграцию SQL вручную (как предыдущие) и выполнить `bun run db:generate` в `mini-services/orders`.
- [ ] Проверка: `bun run test` в `mini-services/orders` (существующие тесты зелёные).

### Task 2: Нормализация и сервис справочника orders

**Files:** создать `mini-services/orders/src/lib/delivery-terms.ts`; тест `mini-services/orders/tests/unit/delivery-terms.test.ts`.

**Interfaces:**
- `normalizePlace(value: string): string` — trim, lower, убрать `ё→е`, префиксы `г.`, `город`, `обл.`, `область` и т.п.
- `actualDeliveryDays(createdAt: Date, deliveredAt: Date): number` — календарные UTC-дни, min 0.
- `refineTermFromDelivered(order: { carrier, addressRegion, addressCity, delivery, createdAt, deliveredAt }): Promise<void>`.
- `lookupDeliveryTerms(input: { carrier?: string; city?: string; region?: string }): Promise<{ carrier, region, city, days }[]>`.

- [ ] Тесты: нормализация, календарные дни, среднее auto, пропуск manual, создание новой строки, отсутствие города.
- [ ] Реализовать сервис; lookup фильтрует по нормализованному городу и опциональному региону/ТК.
- [ ] Прогнать тест.

### Task 3: Внутренний и админ API orders

**Files:**
- создать `mini-services/orders/src/app/api/internal/delivery-terms/route.ts`
- создать `mini-services/orders/src/app/api/admin/delivery-terms/route.ts`, `[id]/route.ts`
- изменить `mini-services/orders/src/app/api/admin/orders/[id]/route.ts`
- изменить `mini-services/orders/src/app/api/internal/orders/route.ts`, `[id]/route.ts`
- тесты `mini-services/orders/tests/unit/admin-delivery-terms.test.ts`, дополнить `admin-orders.test.ts`, `internal-orders.test.ts`.

**Interfaces:**
- `GET /api/internal/delivery-terms?carrier=&city=&region=` (HMAC `readInternalBody`) → `{ terms }`; для `city` пусто → 400.
- `GET /api/admin/delivery-terms` → `{ terms }`; `POST { carrier, region, city, days }` — создать/обновить (upsert по нормализованному ключу), `source=manual`; `PATCH /[id] { carrier?, region?, city?, days? }` → `{ terms }`; `DELETE /[id]` → `{ terms }`. Ошибки 400/401/403/404/409 как в orders.
- `POST /api/internal/orders`: принимает `deliveryInfo?: string` (max 200), пишет в `Order.deliveryInfo`.
- `PATCH /api/internal/orders/[id]`: принимает `deliveryInfo?: string`.
- `PATCH /api/admin/orders/[id]`: `status=delivered` ставит `deliveredAt=new Date()` (если ещё не `delivered`), иначе очищает; после update best-effort `refineTermFromDelivered(updated)` (обёрнуть try/catch).

- [ ] Написать падающие тесты на CRUD/авторизацию, `deliveryInfo`, `deliveredAt` и авто-уточнение.
- [ ] Реализовать роуты.
- [ ] Прогнать тесты orders.

### Task 4: Админка orders — страница справочника и дата доставки

**Files:**
- создать `mini-services/orders/src/app/delivery-terms/page.tsx`, `delivery-terms-view.tsx`
- изменить `mini-services/orders/src/app/page.tsx` (ссылка «Сроки» рядом с «Банки»)
- изменить `mini-services/orders/src/lib/order-ui.ts` (`deliveredAt?: string | null`)
- изменить `mini-services/orders/src/app/orders/[id]/order-view.tsx` (показ даты получения у статуса delivered).

- [ ] Реализовать список/форму добавления/редактирования/удаления по образцу `banks-view.tsx`.
- [ ] Показать `deliveredAt` в карточке заказа.
- [ ] Проверка: `bun run typecheck` в `mini-services/orders`.

### Task 5: Клиент и lookup на сайте

**Files:**
- `src/lib/orders-client.ts`: `lookupDeliveryTerms(input)` (подписанный GET к `/api/internal/delivery-terms`), `deliveryInfo` в `createOrderInOrders`/`updateOrderInOrders`.
- создать `src/lib/delivery-lookup.ts`: нормализация входа, резолв индекса (история orders/Геокодер), выбор минимального срока без ТК.
- создать `src/app/api/delivery-term/route.ts`: `GET ?q=&carrier=` → `{ found, days, region, city }`.
- `src/lib/delivery-term.ts`: `RUSSIA_DELIVERY_FALLBACK = "После оформления заказа"`, `normalizeDeliveryTermInput`, `pickDeliveryTerm`.
- тесты `tests/site/delivery-term-lookup.test.ts`, обновить `tests/site/delivery-term.test.ts`.

- [ ] Тесты: fallback-текст, `q` валидация, город/индекс, выбор минимального срока, недоступность orders → `found:false`.
- [ ] Реализовать.
- [ ] Прогнать `bun run test:site -- tests/site/delivery-term`.

### Task 6: Сохранение срока в адресах и заказах, гостевой UI

**Files:**
- `src/app/api/account/addresses/route.ts` — при методе `carrier` и пустом `deliveryInfo` искать срок по `carrier + city/postalCode` и сохранять `formatDaysTerm(days)`.
- `src/app/api/orders/route.ts` — принимать `deliveryInfo`, если пуст — резолвить по `carrier + addressParts`, передавать в orders.
- `src/app/api/account/orders/route.ts` — резолвить/передавать `deliveryInfo` при смене доставки заказа.
- `src/components/shop/checkout-dialog.tsx` — отправлять `deliveryInfo` в `/api/orders`.
- `src/components/shop/delivery-choice.tsx` — при ручном вводе индекса/города запрашивать `/api/delivery-term`, показывать дату или фолбэк.
- тесты: дополнить `tests/site/addresses-api.test.ts`, `tests/site/account-orders-update.test.ts`, `tests/site/orders-shipper.test.ts` (или отдельный тест создания заказа).

- [ ] Сначала тесты на сохранение срока в адресе и заказе.
- [ ] Реализовать серверные изменения и UI.
- [ ] Прогнать `bun run test:site`, `bun run typecheck`, eslint по изменённым файлам.

### Task 7: Финал

- [ ] `bun run test:site` и тесты orders зелёные.
- [ ] `bun run build` (сайт и orders) или хотя бы typecheck+lint, если build долгий.
- [ ] Обновить спеку при отклонениях, коммиты по задачам, push в `origin/main`.
