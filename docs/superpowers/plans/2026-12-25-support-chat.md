# Чат поддержки сайта с Telegram-пультом Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Добавить на сайт чат поддержки с гостевой и пользовательской историей, выбором заказа для вошедших покупателей, разделом «Поддержка» в админке и ответами операторов из Telegram.

**Architecture:** Источник правды — две новые таблицы в SQLite сайта. Браузер обновляет чат опросом; Telegram-бот на long polling (тот же процесс `scripts/telegram-bot.ts`) зеркалирует сообщения в темы закрытой группы и возвращает ответы операторов в БД. Сбой Telegram не влияет на сохранение сообщений и работу сайта.

**Tech Stack:** Next.js App Router, TypeScript strict, Prisma/SQLite, zod, Vitest, Telegram Bot API, существующие `orders-client` и UI-компоненты.

**Spec:** `docs/superpowers/specs/2026-12-25-support-chat-design.md`

## Global Constraints

- Новых зависимостей нет; используются существующие Next.js, Prisma, zod, Telegram Bot API и компоненты `src/components/ui`.
- Только текст: лимиты 2000 символов для покупателя, 4000 для администратора, имя 100, email 200, телефон 30, `orderId` 64, `clientId` 64.
- Один открытый диалог на пользователя или гостевую cookie. Закрытый диалог доступен для чтения, но не для новых сообщений покупателя.
- Гость: имя обязательно, email или телефон — хотя бы один. Токен 32 случайных байта, в БД только SHA-256; cookie `km_support` httpOnly, `sameSite=lax`, 30 дней, `secure` по HTTPS-запросу.
- В Telegram не уходят позиции заказа, адрес, телефон и email. Только имя в названии темы, номер/статус/сумма заказа и текст сообщения.
- Публичные мутации проверяют `isSameOrigin`; админские GET — `isAdminAllowed` + `isAdminRequest`, мутации — `requireAdmin`.
- Все ответы API с `cache-control: no-store`; ошибки в форме `{ error: string }`.
- Опрос вместо WebSocket/SSE/Redis: виджет и открытый диалог админки — 2500 мс, список админки — 4000 мс, доступность в закрытом виджете — 60000 мс.
- Доступность чата: `enabled && день.enabled && start <= сейчас < end` по `Europe/Moscow`; по умолчанию выключен, расписание Пн–Пт 10:00–19:00, Сб–Вс выходной; интервал только внутри суток (`start < end`). Выключен — виджет скрыт, публичные POST → 403. Вне расписания — виджет показывает офлайн-блок и расписание, публичные POST → 403; история открытого диалога доступна для чтения.
- Модули, импортируемые ботом (`src/lib/telegram.ts`, `src/lib/telegram-support.ts`, `src/lib/support/store.ts`, `src/lib/support/orders.ts`, `src/lib/orders-client.ts`), не используют alias `@/` — только относительные импорты.
- Тесты сайта используют временную БД из `tests/setup.ts`; для заказов — `tests/site/helpers/fake-orders.ts`.

## Review Focus

1. Чужой гость по id или чужой cookie не читает и не пишет в диалог — всегда 404.
2. Вошедший покупатель передаёт чужой `orderId` — 400, заказ не привязывается и не раскрывается.
3. Сервис заказов недоступен: старт с выбранным заказом — 503; общий вопрос работает; админка показывает сообщения без блока заказа.
4. Telegram выключен или упал: сообщения сохраняются, ответы API успешны, ошибка только в логе.
5. Повторные/чужие Telegram-обновления, общая тема без `message_thread_id` и ответ в закрытый диалог не создают сообщений и не зацикливают зеркало.
6. Выключенный чат и время вне расписания: публичные POST → 403; невалидное/пустое расписание в БД → дефолт Пн–Пт 10:00–19:00; изменение настроек в админке действует без перезапуска.

## File Map

- `prisma/schema.prisma` — модели `SupportConversation`, `SupportMessage`, связь у `User`, поля `supportChatEnabled`/`supportSchedule` в `SiteSettings`.
- `src/lib/support/access.ts` — токен, cookie, текущий зритель (гость/пользователь).
- `src/lib/support/rate-limit.ts` — лимиты старта и сообщений.
- `src/lib/support/availability.ts` — расписание, проверка доступности и чтение/запись настроек.
- `src/lib/support/orders.ts` — проверка владельца заказа и загрузка состава для админки.
- `src/lib/support/store.ts` — все операции с диалогами и сообщениями.
- `src/lib/telegram.ts` — расширение отправки (`message_thread_id`, кнопка) и создание темы.
- `src/lib/telegram-support.ts` — формат зеркала, отправка в тему, приём ответа оператора.
- `src/app/api/support/**` — публичный API (включая `GET /api/support/availability`).
- `src/app/api/admin/support/**` — админский API (включая `settings`).
- `src/components/shop/support-widget.tsx` — виджет на витрине.
- `src/components/shop/admin/support-tab.tsx`, `support-conversation.tsx` — раздел поддержки.
- `src/components/shop/admin/admin-panel.tsx` — вкладка и deep link `#support-<id>`.
- `src/app/layout.tsx` — монтирование виджета.
- `scripts/telegram-bot.ts` — обработка сообщений группы поддержки.
- `.env.example`, `docs/production-deploy.md` — `TELEGRAM_SUPPORT_CHAT_ID` и настройка группы.

---

### Task 1: Схема БД, доступ гостя, rate limit и расписание

**Files:**
- Modify: `prisma/schema.prisma`
- Create: migration `prisma/migrations/<timestamp>_support_chat/migration.sql` (генерируется Prisma)
- Create: `src/lib/support/access.ts`
- Create: `src/lib/support/rate-limit.ts`
- Create: `src/lib/support/availability.ts`
- Test: `tests/site/support-access.test.ts`, `tests/site/support-availability.test.ts`

**Interfaces:**
- Produces: `SUPPORT_COOKIE = "km_support"`, `SUPPORT_COOKIE_MAX_AGE = 2_592_000`.
- Produces: `newSupportToken(): string`, `hashSupportToken(token: string): string`, `readSupportToken(request: Request): string | null`, `supportCookieOptions(request: Request): { httpOnly: true; sameSite: "lax"; secure: boolean; path: "/"; maxAge: number }`.
- Produces: `allowSupportRequest(key: string, limit: number, windowMs: number, now?: number): boolean`, `resetSupportRateLimits(): void`.
- Produces: `WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const`, `SupportScheduleDay = { enabled: boolean; start: string; end: string }`, `SupportSchedule = { timezone: "Europe/Moscow"; days: Record<Weekday, SupportScheduleDay> }`, `SupportAvailability = { enabled: boolean; available: boolean; scheduleText: string }`.
- Produces: `defaultSupportSchedule(): SupportSchedule` (Пн–Пт 10:00–19:00, Сб–Вс выходной), `parseSupportSchedule(json: string): SupportSchedule` (невалидно/пусто → дефолт по дням), `validateSupportSchedule(input: unknown): SupportSchedule | null` (строгий разбор для PATCH: все 7 дней, `HH:MM`, `start < end`), `formatSupportSchedule(schedule): string` (`Пн–Пт 10:00–19:00, Сб–Вс выходной`), `evaluateSupportAvailability({ enabled, schedule, now }): SupportAvailability`.
- Produces: `getSupportSettings(now?: Date): Promise<SupportAvailability & { schedule: SupportSchedule }>`, `saveSupportSettings({ enabled, schedule }): Promise<SupportAvailability & { schedule: SupportSchedule }>` (singleton `SiteSettings` id=1 через `db`).

- [ ] **Step 1: Написать падающие тесты примитивов**

```ts
// tests/site/support-access.test.ts
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { hashSupportToken, newSupportToken, supportCookieOptions } from "@/lib/support/access";
import { allowSupportRequest, resetSupportRateLimits } from "@/lib/support/rate-limit";

it("токен уникален, длинный, в БД идёт sha256", () => {
  const token = newSupportToken();
  expect(token.length).toBeGreaterThanOrEqual(43);
  expect(newSupportToken()).not.toBe(token);
  expect(hashSupportToken(token)).toBe(createHash("sha256").update(token).digest("hex"));
});

it("cookie гостя: httpOnly, lax, 30 дней, secure по HTTPS", () => {
  const http = new Request("http://localhost:3000/");
  const https = new Request("http://localhost:3000/", { headers: { "x-forwarded-proto": "https" } });
  expect(supportCookieOptions(http)).toMatchObject({ httpOnly: true, sameSite: "lax", secure: false, maxAge: 2_592_000 });
  expect(supportCookieOptions(https).secure).toBe(true);
});

describe("rate limit", () => {
  beforeEach(resetSupportRateLimits);
  it("пропускает limit запросов за окно и отпускает после", () => {
    expect(allowSupportRequest("k", 2, 1000, 1000)).toBe(true);
    expect(allowSupportRequest("k", 2, 1000, 1100)).toBe(true);
    expect(allowSupportRequest("k", 2, 1000, 1200)).toBe(false);
    expect(allowSupportRequest("k", 2, 1000, 2100)).toBe(true);
  });
});
```

```ts
// tests/site/support-availability.test.ts
import { describe, expect, it } from "vitest";
import {
  defaultSupportSchedule,
  evaluateSupportAvailability,
  formatSupportSchedule,
  parseSupportSchedule,
  validateSupportSchedule,
} from "@/lib/support/availability";

const MON_10_MSK = new Date("2026-12-28T07:00:00Z"); // Пн, 10:00 Москва
const MON_19_MSK = new Date("2026-12-28T16:00:00Z"); // Пн, 19:00 Москва
const SUN_12_MSK = new Date("2026-12-27T09:00:00Z"); // Вс, 12:00 Москва

describe("расписание поддержки", () => {
  it("дефолт: Пн–Пт 10:00–19:00, выходные закрыты, чат выключен", () => {
    const schedule = defaultSupportSchedule();
    expect(schedule.timezone).toBe("Europe/Moscow");
    expect(schedule.days.mon).toEqual({ enabled: true, start: "10:00", end: "19:00" });
    expect(schedule.days.sun).toEqual({ enabled: false, start: "10:00", end: "19:00" });
    expect(formatSupportSchedule(schedule)).toBe("Пн–Пт 10:00–19:00, Сб–Вс выходной");
    expect(evaluateSupportAvailability({ enabled: false, schedule, now: MON_10_MSK }))
      .toMatchObject({ enabled: false, available: false });
  });

  it("доступно внутри интервала [start, end) в московском времени", () => {
    const schedule = defaultSupportSchedule();
    expect(evaluateSupportAvailability({ enabled: true, schedule, now: MON_10_MSK }).available).toBe(true);
    expect(evaluateSupportAvailability({ enabled: true, schedule, now: MON_19_MSK }).available).toBe(false);
    expect(evaluateSupportAvailability({ enabled: true, schedule, now: SUN_12_MSK }).available).toBe(false);
  });

  it("пустой или битый JSON → дефолт; невалидный день → дефолт дня", () => {
    expect(parseSupportSchedule("")).toEqual(defaultSupportSchedule());
    expect(parseSupportSchedule("not json")).toEqual(defaultSupportSchedule());
    expect(parseSupportSchedule("{}")).toEqual(defaultSupportSchedule());
    const broken = defaultSupportSchedule();
    broken.days.mon = { enabled: true, start: "19:00", end: "10:00" };
    expect(parseSupportSchedule(JSON.stringify(broken)).days.mon).toEqual({ enabled: true, start: "10:00", end: "19:00" });
  });

  it("строгая валидация PATCH: все дни, HH:MM, start < end", () => {
    const valid = defaultSupportSchedule();
    expect(validateSupportSchedule(valid)).toEqual(valid);
    expect(validateSupportSchedule({ timezone: "UTC", days: valid.days })).toBeNull();
    expect(validateSupportSchedule({ timezone: "Europe/Moscow", days: { mon: valid.days.mon } })).toBeNull();
    expect(validateSupportSchedule({
      timezone: "Europe/Moscow",
      days: { ...valid.days, mon: { enabled: true, start: "19:00", end: "10:00" } },
    })).toBeNull();
    expect(validateSupportSchedule({
      timezone: "Europe/Moscow",
      days: { ...valid.days, mon: { enabled: true, start: "9:00", end: "19:00" } },
    })).toBeNull();
  });
});
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `bunx vitest run --project site tests/site/support-access.test.ts tests/site/support-availability.test.ts`
Expected: FAIL — модули `support/access`, `support/rate-limit`, `support/availability` не найдены.

- [ ] **Step 3: Добавить модели и поля в `prisma/schema.prisma`**

В `SiteSettings` добавить:

```prisma
  supportChatEnabled  Boolean @default(false)
  supportSchedule     String  @default("{}")
```


Добавить у `User` строку `supportConversations SupportConversation[]` и модели:

```prisma
model SupportConversation {
  id               String    @id @default(cuid())
  userId           String?
  user             User?     @relation(fields: [userId], references: [id], onDelete: SetNull)
  guestName        String    @default("")
  contactEmail     String    @default("")
  contactPhone     String    @default("")
  accessTokenHash  String?   @unique
  orderId          String?
  orderNumber      String?
  status           String    @default("open") // open | closed
  sourcePage       String    @default("")
  adminUnread      Int       @default(0)
  lastMessageAt    DateTime  @default(now())
  telegramChatId   String?
  telegramThreadId Int?
  createdAt        DateTime  @default(now())
  closedAt         DateTime?
  messages         SupportMessage[]
  @@unique([telegramChatId, telegramThreadId])
  @@index([userId, status])
  @@index([status, lastMessageAt])
}

model SupportMessage {
  id                String              @id @default(cuid())
  conversationId    String
  conversation      SupportConversation @relation(fields: [conversationId], references: [id], onDelete: Cascade)
  author            String // customer | admin
  body              String
  adminLabel        String              @default("")
  source            String              @default("site") // site | telegram
  clientId          String?
  telegramMessageId Int?                @unique
  createdAt         DateTime            @default(now())
  @@unique([conversationId, clientId])
  @@index([conversationId, createdAt])
}
```

- [ ] **Step 4: Создать миграцию и клиент Prisma**

Run: `bunx prisma migrate dev --name support_chat`
Run: `bun run db:generate`
Expected: миграция применена, клиент сгенерирован без ошибок.

- [ ] **Step 5: Реализовать `access.ts` и `rate-limit.ts`**

`access.ts`: 32 случайных байта `base64url` для токена; SHA-256 hex для хранения; разбор cookie вручную (как `readCookie` в `admin-auth.ts`); `secure` — истина, если `x-forwarded-proto` начинается с `https` или URL запроса `https:`.

`rate-limit.ts`: `Map<string, number[]>`; хранит метки времени в окне; при размере карты больше 5000 удаляет ключи без свежих меток; `resetSupportRateLimits` очищает карту.

`availability.ts`: `WEEKDAYS` и русские подписи `Пн…Вс`; дефолт Пн–Пт 10:00–19:00, Сб–Вс `enabled: false` с теми же часами. `validateSupportSchedule` проверяет строгую форму: корень ровно `{ timezone, days }`, `timezone === "Europe/Moscow"`, `days` ровно 7 дней, каждый день ровно `{ enabled: boolean, start, end }`, `start`/`end` строго `/^([01]\d|2[0-3]):[0-5]\d$/` и `start < end`; лишние/недостающие поля → `null`. `parseSupportSchedule`: `JSON.parse` в try/catch; для каждого дня валидная запись берётся из JSON, невалидная/отсутствующая — из дефолта; `timezone` всегда московский. `formatSupportSchedule`: группирует подряд идущие дни с одинаковым `{ enabled, start, end }`; рабочий диапазон — `Пн–Пт 10:00–19:00`, выходной — `Сб–Вс выходной`, группы через `, `. `evaluateSupportAvailability`: получить день недели и `HH:MM` через `Intl.DateTimeFormat("en-GB", { timeZone: schedule.timezone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })`, сопоставить `short` (`Mon`…`Sun`) с `mon`…`sun`, вернуть `available = enabled && day.enabled && start <= now <= end (без правой границы)` и `scheduleText = formatSupportSchedule(schedule)`. `getSupportSettings`: `db.siteSettings.findUnique({ where: { id: 1 } })`; нет строки → `enabled: false` + дефолтное расписание; есть → `parseSupportSchedule(row.supportSchedule)` и `evaluateSupportAvailability({ enabled: row.supportChatEnabled, schedule, now })`. `saveSupportSettings`: проверить расписание через `validateSupportSchedule` (вызывающий уже провалидировал, но не доверять), `upsert` id=1 с полями `supportChatEnabled`/`supportSchedule: JSON.stringify(schedule)`, вернуть `getSupportSettings()`-подобный результат.

- [ ] **Step 6: Прогнать тесты и типы**

Run: `bunx vitest run --project site tests/site/support-access.test.ts tests/site/support-availability.test.ts`
Run: `bun run typecheck`
Expected: PASS, ошибок типов нет.

- [ ] **Step 7: Commit**

```bash
git add prisma/schema.prisma prisma/migrations src/lib/support/access.ts src/lib/support/rate-limit.ts src/lib/support/availability.ts tests/site/support-access.test.ts tests/site/support-availability.test.ts
git commit -m "feat: add support chat schema, access primitives and availability schedule"
```

---

### Task 2: Зритель, заказы и хранилище диалогов

**Files:**
- Create: `src/lib/support/orders.ts`
- Create: `src/lib/support/viewer.ts`
- Create: `src/lib/support/store.ts`
- Test: `tests/site/support-store.test.ts`

**Interfaces:**
- Produces: `SupportViewer = { kind: "user"; userId: string; name: string; email: string; phone: string } | { kind: "guest"; token: string | null }`.
- Produces: `resolveSupportViewer(request: NextRequest): Promise<SupportViewer>`.
- Produces: `SupportOrderSummary = { id: string; number: string; status: string; total: number; createdAt: string; items: { name: string; quantity: number }[] }`.
- Produces: `verifySupportOrder(userId, orderId)` → `{ state: "ok"; order: { id; number } } | { state: "invalid" } | { state: "unavailable" }`.
- Produces: `loadSupportOrder(userId, orderId)` → `{ state: "ok"; order: SupportOrderSummary } | { state: "not_found" } | { state: "unavailable" }`.
- Produces типы и функции `store.ts`:
  - `SupportConversationView = { id; status: "open" | "closed"; orderNumber: string | null; createdAt: string; closedAt: string | null }`
  - `SupportMessageView = { id; author: "customer" | "admin"; body; adminLabel; createdAt: string }`
  - `SupportConversationDetailView = SupportConversationView & { userId: string | null; guestName; contactEmail; contactPhone; sourcePage }`
  - `getCustomerConversation(viewer)` → `{ conversation; messages } | null` (последний диалог зрителя, включая закрытый; открытый приоритетнее)
  - `createConversationWithMessage({ viewer, guest?, order?, body, clientId, sourcePage })` → `{ token: string | null; created: boolean; conversation; messages }`
  - `addCustomerMessage({ viewer, conversationId, body, clientId })` → `{ ok: true; message; created: boolean } | { ok: false; reason: "not_found" | "closed" }`
  - `addAdminMessage({ conversationId, body, clientId, adminLabel })` → `{ ok: true; message; created: boolean } | { ok: false; reason: "not_found" | "closed" }`
  - `addTelegramAdminMessage({ chatId, threadId, telegramMessageId, body, adminLabel })` → `"added" | "duplicate" | "unknown" | "closed"`
  - `listSupportConversations({ status })`, `getSupportConversationForAdmin(id)`, `markSupportConversationRead(id)`, `setSupportConversationStatus(id, status)`.

- [ ] **Step 1: Написать падающие тесты хранилища и адаптера заказов**

Покрыть:

- гость создаёт диалог с первым сообщением → `getCustomerConversation` с тем же токеном возвращает его, с другим токеном — `null`;
- чужой `userId` не видит пользовательский диалог;
- повторный `clientId` возвращает `created: false` и не создаёт второе сообщение;
- закрытый диалог: `addCustomerMessage` → `{ ok: false, reason: "closed" }`;
- `addTelegramAdminMessage` по паре chat/thread добавляет сообщение и сбрасывает `adminUnread`; повтор с тем же `telegramMessageId` → `"duplicate"`; неизвестная тема → `"unknown"`;
- `markSupportConversationRead` сбрасывает счётчик;
- с фейковым orders (`startFakeOrders`): свой заказ → `ok`, чужой → `invalid`, HTTP 500 → `unavailable`; `loadSupportOrder` возвращает только `{ name, quantity }[]` в `items`, без адреса/телефона/email.

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `bunx vitest run --project site tests/site/support-store.test.ts`
Expected: FAIL — модули не найдены.

- [ ] **Step 3: Реализовать `orders.ts`**

Через `fetchAccountOrders(userId)` из `../orders-client`. Искать заказ по `id`. `OrdersUnavailableError` → `unavailable`. В `loadSupportOrder` маппить только `id`, `number`, `status`, `total`, `createdAt` и `items: order.items.map(({ name, quantity }) => ({ name, quantity }))`.

- [ ] **Step 4: Реализовать `viewer.ts`**

`resolveSupportViewer`: `auth.api.getSession({ headers: request.headers })`; если сессия есть — загрузить `User` (`name`, `email`, `phone`) и вернуть `kind: "user"`. Иначе вернуть `{ kind: "guest", token: readSupportToken(request) }`.

- [ ] **Step 5: Реализовать `store.ts`**

Правила:

- `getCustomerConversation`: для пользователя искать по `userId`, для гостя — по хэшу токена; вернуть последний диалог (сначала открытый, иначе последний закрытый).
- `createConversationWithMessage`: в транзакции проверить открытый диалог зрителя; если есть — вернуть его (`created: false`, `token: null`). Иначе создать диалог (`adminUnread: 1`, гостю — `accessTokenHash`), первое сообщение и вернуть сырой токен только для нового гостя. Для пользователя брать имя/контакты из `viewer`, `order` сохранять как `orderId`/`orderNumber`.
- `addCustomerMessage` / `addAdminMessage`: сообщение и обновление счётчика/`lastMessageAt` в одной транзакции; повторный `clientId` возвращает существующее сообщение с `created: false`; закрытый диалог — `closed`.
- `addTelegramAdminMessage`: найти диалог по `telegramChatId` и `telegramThreadId`; `telegramMessageId` уже есть → `duplicate`; закрытый → `closed`; иначе создать сообщение с `source: "telegram"`, `adminUnread: 0`.
- `listSupportConversations`: сортировка `lastMessageAt desc`, лимит 100, последнее сообщение в элемент списка, фильтр по статусу.
- DTO-даты сериализовать в ISO-строки.

- [ ] **Step 6: Прогнать тесты**

Run: `bunx vitest run --project site tests/site/support-store.test.ts`
Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/lib/support/orders.ts src/lib/support/viewer.ts src/lib/support/store.ts tests/site/support-store.test.ts
git commit -m "feat: add support conversation store and order binding"
```

---

### Task 3: Публичный API чата

**Files:**
- Create: `src/app/api/support/availability/route.ts`
- Create: `src/app/api/support/conversation/route.ts`
- Create: `src/app/api/support/conversations/route.ts`
- Create: `src/app/api/support/conversations/[id]/messages/route.ts`
- Test: `tests/site/support-api.test.ts`

**Interfaces:**
- `GET /api/support/availability` → `{ enabled, available, scheduleText }` без авторизации.
- `GET /api/support/conversation` → `{ availability: { enabled, available, scheduleText }, viewer: { kind: "user" | "guest" }, conversation: SupportConversationView | null, messages: SupportMessageView[] }`.
- `POST /api/support/conversations` — тело `{ body, clientId, sourcePage?, guestName?, contactEmail?, contactPhone?, orderId? }`; ответ `{ conversation, messages }`, гость получает `Set-Cookie: km_support=...`. Недоступный чат → 403.
- `POST /api/support/conversations/[id]/messages` — тело `{ body, clientId }`; ответ `{ message }`. Недоступный чат → 403.

- [ ] **Step 1: Написать падающие контрактные тесты API**

Покрыть:

- `GET /api/support/availability` отдаёт `{ enabled, available, scheduleText }` без cookie;
- `POST /api/support/conversations` без `Origin` → 403; без контакта у гостя → 400; успешный guest → 200 и `set-cookie` с `km_support`, `HttpOnly`, `SameSite=Lax`; повтор с этой cookie → тот же id диалога и одно сообщение;
- вошедший пользователь: свой заказ из фейкового orders привязывается (`orderNumber`), чужой `orderId` → 400, orders HTTP 500 → 503, без `orderId` → 200; гость с `orderId` → 400;
- `GET /api/support/conversation`: гость без cookie → `conversation: null`; с cookie видит свои сообщения; чужой токен не видит диалог; в ответе есть `availability`;
- `POST .../messages`: чужой id → 404; закрытый диалог → 409; повторный `clientId` не создаёт дубль; после 15 сообщений с одного IP за минуту → 429 (сбросить лимиты в `beforeEach`);
- доступность: при `getSupportSettings` → `{ enabled: false, ... }` оба публичных POST → 403 и запись не создаётся; при `{ enabled: true, available: false }` оба POST → 403; `GET /api/support/conversation` при этом всё равно возвращает историю диалога;
- при `TELEGRAM_SUPPORT_CHAT_ID` не заданном сообщения создаются без сетевых вызовов.

Чтобы тесты не зависели от singleton-строки `SiteSettings` в параллельных файлах, в `tests/site/support-api.test.ts` замокать `getSupportSettings` из `@/lib/support/availability` через `vi.hoisted` + `vi.mock`: по умолчанию `{ enabled: true, available: true, scheduleText: "Пн–Пт 10:00–19:00, Сб–Вс выходной", schedule: defaultSupportSchedule() }`, для проверок 403 переключать `enabled`/`available`. Реальную связку с БД проверяет `tests/site/admin-support-api.test.ts` (Task 6).

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `bunx vitest run --project site tests/site/support-api.test.ts`
Expected: FAIL — маршруты не найдены.

- [ ] **Step 3: Реализовать маршруты**

Во всех: `export const dynamic = "force-dynamic"`, `runtime = "nodejs"`, ответы `no-store`. Схемы zod с лимитами из Global Constraints; `body` и `clientId` обязательны, `body.trim().length >= 1`. Для публичных POST — `isSameOrigin` → 403, затем `getSupportSettings()`: если `!enabled || !available` → 403 `{ error: "Чат поддержки сейчас недоступен" }`. Ключ rate limit — `nearestProxyIp(request) ?? "unknown"`; для старта `start:<ip>` (5 / 10 минут), для сообщений `message:<ip>` (15 / 1 минута).

`GET /api/support/availability`: `const { enabled, available, scheduleText } = await getSupportSettings();` → `NextResponse.json({ enabled, available, scheduleText }, { headers: { "cache-control": "no-store" } })`.

`GET /api/support/conversation`: в ответ добавить `availability: { enabled, available, scheduleText }` из `getSupportSettings()`; историю отдавать независимо от доступности.

`POST /api/support/conversations`:

1. `resolveSupportViewer`.
2. Для гостя: `guestName` обязателен, хотя бы один из `contactEmail`/`contactPhone`; `orderId` запрещён → 400.
3. Для пользователя с `orderId`: `verifySupportOrder`; `invalid` → 400, `unavailable` → 503; `ok` → `{ id, number }`.
4. `createConversationWithMessage`; если вернулся токен — поставить cookie через `NextResponse` с `supportCookieOptions(request)`.
5. Вернуть `{ conversation, messages }`.

`POST .../messages`: 404 для `not_found`, 409 для `closed`. Зеркалирование в Telegram в этом задании не подключается — вызов `void mirrorSupportMessage(...)` добавляется в Task 5.

- [ ] **Step 4: Прогнать тесты**

Run: `bunx vitest run --project site tests/site/support-api.test.ts`
Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/support tests/site/support-api.test.ts
git commit -m "feat: add public support chat API"
```

---

### Task 4: Telegram — API-расширения и формирование сообщений

**Files:**
- Modify: `src/lib/telegram.ts`
- Create: `src/lib/telegram-support.ts` (в этой задаче только чистые функции)
- Test: `tests/site/telegram-support.test.ts`

**Interfaces:**
- Produces: `TelegramSendOptions = { threadId?: number; button?: { text: string; url: string } }`.
- Produces: `sendTelegramMessage(chatId, text, options?: TelegramSendOptions): Promise<boolean>` (существующие вызовы без третьего аргумента не меняются).
- Produces: `createTelegramForumTopic(chatId: string, name: string): Promise<{ threadId: number } | null>`.
- Produces: `supportTopicName({ displayName, orderNumber, id }): string`.
- Produces: `supportAdminUrl(conversationId: string): string | null`.
- Produces: `buildSupportMirrorPayload({ conversation, message, order, first, adminUrl })` → `{ text: string; button?: { text: string; url: string } } | null`.

- [ ] **Step 1: Написать падающие тесты формата**

Проверить:

- `supportTopicName({ displayName: "Анна", orderNumber: "КМ-123456", id: "abc123" }) === "КМ-123456 · Анна"`;
- без заказа — `"Анна #abc123"`; пустое имя → `"Гость"`; длина не больше 128, переводы строк заменены пробелами;
- `buildSupportMirrorPayload` для первого сообщения покупателя с заказом содержит номер, `orderStatusLabel(status)`, `formatRub(total)` и текст; **не содержит** названий позиций, адреса, телефона и email, даже если они переданы в `order` или соседних полях;
- последующие сообщения покупателя начинаются с `Покупатель: `, ответ из админки — с `Оператор: `; сообщение с `source: "telegram"` → `null`;
- текст длиннее 4000 символов обрезается с `…`;
- кнопка «Открыть в поддержке» есть у сообщений покупателя при валидном `adminUrl` и отсутствует у ответа оператора;
- `supportAdminUrl("c1")` при `PUBLIC_SITE_URL=https://shop.example` → `https://shop.example/?admin=1#support-c1`; для `http://localhost:3000` → `null`.

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `bunx vitest run --project site tests/site/telegram-support.test.ts`
Expected: FAIL — экспорты не найдены.

- [ ] **Step 3: Расширить `src/lib/telegram.ts`**

Остаётся без БД и alias-импортов. В `sendMessage` добавлять `message_thread_id`, если передан `threadId`, и `reply_markup.inline_keyboard`, если передана кнопка; текст резать до 4000 символов с `…`. `createTelegramForumTopic` вызывает `createForumTopic` и возвращает `message_thread_id` из `result`; ошибка/сеть → `null` и запись в `console.error`, как у существующих методов.

- [ ] **Step 4: Реализовать чистые функции в `src/lib/telegram-support.ts`**

Относительные импорты `./order-status`, `./telegram`. Первое сообщение покупателя:

```text
Заказ КМ-123456
Статус: Отправлен
Сумма: 4 990 ₽

Покупатель: <текст>
```

Без заказа — только `Покупатель: <текст>` (и префикс `Оператор: ` для админских). `first` управляет добавлением шапки заказа. В `payload` заказа передаётся только `{ number, status, total } | null`; позиции в формировании не участвуют.

- [ ] **Step 5: Прогнать тесты**

Run: `bunx vitest run --project site tests/site/telegram-support.test.ts tests/site/telegram.test.ts`
Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/telegram.ts src/lib/telegram-support.ts tests/site/telegram-support.test.ts
git commit -m "feat: add Telegram support message formatting"
```

---

### Task 5: Telegram — зеркало, приём ответов и бот

**Files:**
- Modify: `src/lib/telegram-support.ts`
- Modify: `scripts/telegram-bot.ts`
- Modify: `.env.example`
- Test: `tests/site/telegram-support-db.test.ts`

**Interfaces:**
- Produces: `mirrorSupportMessage(conversationId: string, messageId: string): Promise<boolean>`.
- Produces: `receiveTelegramAdminMessage({ chatId, threadId?, messageId, text, username? }): Promise<"added" | "duplicate" | "unknown" | "closed" | "ignored">`.
- Потребляет: `sendTelegramMessage`, `createTelegramForumTopic`, `supportTopicName`, `buildSupportMirrorPayload`, `supportAdminUrl`, `addTelegramAdminMessage`, `loadSupportOrder`.

- [ ] **Step 1: Написать падающие тесты приёма из Telegram**

С реальной тестовой БД:

- `receiveTelegramAdminMessage` с chatId не равным `TELEGRAM_SUPPORT_CHAT_ID` → `"ignored"`, сообщений нет;
- без `threadId` → `"ignored"`;
- неизвестная тема → `"unknown"`;
- валидная тема открытого диалога добавляет сообщение `author: "admin"`, `source: "telegram"`, `adminLabel: "@operator"`, сбрасывает `adminUnread`;
- повтор с тем же `messageId` → `"duplicate"`, число сообщений не меняется;
- закрытый диалог → `"closed"`;
- `mirrorSupportMessage` без `TELEGRAM_SUPPORT_CHAT_ID` → `false` без сетевых вызовов; сообщение с `source: "telegram"` → `false`.

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `bunx vitest run --project site tests/site/telegram-support-db.test.ts`
Expected: FAIL — функции не найдены.

- [ ] **Step 3: Реализовать зеркало и приём в `telegram-support.ts`**

`receiveTelegramAdminMessage`: проверить env и наличие `threadId`; текст обрезать/валидировать (`trim`, 1..4000); `adminLabel = username ? "@" + username : "Оператор"`; вызвать `addTelegramAdminMessage`.

`mirrorSupportMessage`:

- без env → `false`; работает только для сообщений `source === "site"`;
- сериализовать вызовы по `conversationId` через `Map<string, Promise<unknown>>`, чтобы два быстрых сообщения не создали две темы;
- загрузить диалог, сообщение и имя пользователя/гостя; если темы нет — `createTelegramForumTopic`, сохранить `telegramChatId`/`telegramThreadId`; сбой → `false` без исключения;
- заказ загружать только если есть `userId` и `orderId`: `loadSupportOrder`; `ok` → `{ number, status, total }`, иначе `null`;
- первым считать сообщение, у которого нет более ранних сообщений в диалоге;
- вызвать `buildSupportMirrorPayload` и `sendTelegramMessage(chatId, text, { threadId, button })`; любые ошибки ловить и логировать, возвращать `boolean`.

- [ ] **Step 4: Подключить зеркало в публичном API**

В `POST /api/support/conversations` и `POST .../messages` после создания нового сообщения вызывать `void mirrorSupportMessage(...)` (ошибка не влияет на ответ). Админский ответ подключит Task 6.

- [ ] **Step 5: Обновить `scripts/telegram-bot.ts` и `.env.example`**

В интерфейс сообщения добавить `message_id`, `message_thread_id?`, `from.is_bot?`, `chat.type`. В `handleMessage`:

- если `String(message.chat.id) === process.env.TELEGRAM_SUPPORT_CHAT_ID`: игнорировать ботов, сообщения без текста и без `message_thread_id`; вызвать `receiveTelegramAdminMessage`; при `"closed"` отправить в тему «Диалог закрыт — откройте его в админке.»; остальные результаты молча игнорировать; выйти;
- иначе оставить существующие `/start`, `/stop` и ответ про команды без изменений.

`.env.example`: добавить `TELEGRAM_SUPPORT_CHAT_ID=` с комментарием, что это закрытая группа с темами, бот — администратор с правом управления темами, пустое значение отключает зеркало.

- [ ] **Step 6: Прогнать тесты**

Run: `bunx vitest run --project site tests/site/telegram-support-db.test.ts tests/site/telegram-support.test.ts tests/site/support-api.test.ts`
Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 7: Ручная проверка с тестовым ботом и группой**

Запустить `bun run dev` и `bun run telegram:bot`, создать диалог, убедиться: появилась тема, пришло сообщение с номером/статусом/суммой (без позиций), ответ в теме появился в виджете, повторное обновление не создало дубль. Остановить бота и убедиться, что сообщения сайта сохраняются.

- [ ] **Step 8: Commit**

```bash
git add src/lib/telegram-support.ts scripts/telegram-bot.ts .env.example tests/site/telegram-support-db.test.ts src/app/api/support
git commit -m "feat: mirror support chats to Telegram topics"
```

---

### Task 6: Админский API поддержки

**Files:**
- Create: `src/app/api/admin/support/settings/route.ts`
- Create: `src/app/api/admin/support/conversations/route.ts`
- Create: `src/app/api/admin/support/conversations/[id]/route.ts`
- Create: `src/app/api/admin/support/conversations/[id]/read/route.ts`
- Create: `src/app/api/admin/support/conversations/[id]/messages/route.ts`
- Test: `tests/site/admin-support-api.test.ts`

**Interfaces:**
- `GET /api/admin/support/settings` → `{ enabled, schedule, scheduleText, available }`.
- `PATCH /api/admin/support/settings` — `{ enabled, schedule }` → то же состояние после сохранения; невалидные данные → 400.
- `GET /api/admin/support/conversations?status=open|closed|all` → `{ items: SupportConversationListItem[] }`; статус по умолчанию `open`.
- `GET /api/admin/support/conversations/[id]` → `{ conversation, messages, order: SupportOrderSummary | null, orderUnavailable: boolean }`.
- `POST .../read` → `{ ok: true }`.
- `POST .../messages` — `{ body, clientId }` → `{ message }`; после нового сообщения — зеркало в Telegram.
- `PATCH .../[id]` — `{ status: "open" | "closed" }` → `{ ok: true }`.

- [ ] **Step 1: Написать падающие тесты админского API**

Покрыть:

- без cookie `km_admin` → 401; чужой Origin на мутации → 403; неверный `status` в query → 400;
- настройки: без cookie → 401; `GET` при пустой `SiteSettings` возвращает `{ enabled: false, schedule: defaultSupportSchedule(), available: false }` и `scheduleText`; `PATCH` с валидным `{ enabled: true, schedule: все дни 00:00–23:59 }` → 200, сохраняется, `GET` публичного `/api/support/availability` показывает `enabled: true, available: true`; после `PATCH` обратно `enabled: false` публичный `GET` показывает `enabled: false, available: false`; `PATCH` с `start >= end`, неверным форматом времени, отсутствующим днём или лишним полем/не булевым `enabled` → 400 и настройки не меняются;
- список открытых содержит созданный диалог, `closed` его не содержит; `adminUnread` виден;
- detail возвращает сообщения; после `POST read` счётчик становится 0;
- ответ администратора создаёт сообщение `author: "admin"`, `adminLabel: "Поддержка"`, сбрасывает unread; повторный `clientId` не дублирует; закрытый диалог → 409;
- `PATCH { status: "closed" }` закрывает, после этого публичный `POST .../messages` → 409; `PATCH { status: "open" }` открывает;
- диалог пользователя с привязанным заказом и фейковым orders: `order` содержит `number`, `status`, `total`, `items: [{ name, quantity }]` и не содержит `address`, `phone`, `email`;
- при HTTP 500 от orders detail возвращает 200, `order: null`, `orderUnavailable: true`, сообщения на месте.

Этот файл — единственный, кто пишет `SiteSettings` в тестах; в начале каждого теста с настройками сбрасывать строку (`db.siteSettings.deleteMany()`), чтобы порядок тестов не влиял. Тесты диалогов, дергающие публичный POST, должны предварительно включить чат на все сутки (та же `saveSupportSettings`), иначе по умолчанию будет 403.

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `bunx vitest run --project site tests/site/admin-support-api.test.ts`
Expected: FAIL — маршруты не найдены.

- [ ] **Step 3: Реализовать маршруты**

GET: как в `src/app/api/admin/reviews/route.ts` — `isAdminAllowed` → `publicEdgeNotFound()`, затем `isAdminRequest` → 401. Мутации: `requireAdmin(request)` (он уже проверяет `isSameOrigin`). Все ответы `no-store`.

Settings: `GET` → `getSupportSettings()`. `PATCH`: zod `.strict()` `{ enabled: z.boolean(), schedule: z.unknown() }`, затем `validateSupportSchedule(schedule)`; `null` → 400 `{ error: "Некорректное расписание" }`; иначе `saveSupportSettings({ enabled, schedule: validated })` → вернуть `{ enabled, schedule, scheduleText, available }`. Настройки читаются из БД на каждом запросе, кэша нет — изменения применяются без перезапуска.

Detail: `getSupportConversationForAdmin(id)`; если `null` → 404. Если есть `orderId` и `userId` — `loadSupportOrder`; `state === "ok"` → замапить `SupportOrderSummary` без адреса/телефона/email; `unavailable` → `order: null`, `orderUnavailable: true`; `not_found` → `order: null`, `orderUnavailable: false`.

`messages`: zod-лимит 4000, `adminLabel: "Поддержка"`; `closed` → 409; после `created: true` — `void mirrorSupportMessage(...)`.

`PATCH`: `closed` ставит `closedAt`, `open` очищает; несуществующий id → 404.

- [ ] **Step 4: Прогнать тесты и типы**

Run: `bunx vitest run --project site tests/site/admin-support-api.test.ts`
Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/admin/support tests/site/admin-support-api.test.ts
git commit -m "feat: add admin support conversations API"
```

---

### Task 7: Виджет чата на витрине

**Files:**
- Create: `src/components/shop/support-widget.tsx`
- Modify: `src/app/layout.tsx`

**Interfaces:**
- Потребляет: `GET /api/support/availability`, `GET /api/support/conversation` (включая `availability`), `POST /api/support/conversations`, `POST /api/support/conversations/[id]/messages`, `GET /api/account/orders`, `orderStatusLabel` из `@/lib/order-status`, UI-компоненты `Button`, `Textarea`, `Select`.
- Тип `SupportAvailability = { enabled: boolean; available: boolean; scheduleText: string }` (в `src/lib/support/availability.ts`, импорт в клиент только типов или локальное дублирование формы ответа — без импорта серверного кода с `db` в клиентский компонент).

- [ ] **Step 1: Создать компонент виджета**

Поведение:

- возвращает `null`, если в `window.location.search` есть `admin=1` (админка на том же URL);
- при монтировании и далее каждые 60000 мс, пока окно закрыто, запрашивает `GET /api/support/availability`; пока ответа нет или `enabled === false` — возвращает `null` (кнопка скрыта); при `enabled: true` кнопка видна;
- кнопка «Поддержка» с `aria-label="Открыть чат поддержки"` в правом нижнем углу; окно с `role="dialog"`, `aria-modal="true"`, закрытие по Esc и кнопке, фокус внутрь при открытии;
- при открытии: `GET /api/support/conversation`; из ответа обновлять `availability`; если диалог есть — показать историю; если `available === false` — вместо формы показывать «Поддержка сейчас недоступна», `scheduleText` и не давать отправить; если `available === true` — показать поле ввода (или форму первого сообщения);
- если диалога нет и `available === true`: для гостя поля «Имя», «Email или телефон», для вошедшего — выбор заказа из `GET /api/account/orders` (последние 10, новые первыми: номер, дата, статус, сумма) + пункт «Общий вопрос»; текст первого сообщения; если `available === false` — только офлайн-блок с расписанием, без формы;
- отправка первого сообщения: `POST /api/support/conversations` с `body`, `clientId = crypto.randomUUID()`, `sourcePage = location.pathname`, для гостя — имя/контакты, для пользователя — выбранный `orderId` или `undefined`;
- отправка следующих: `POST /api/support/conversations/[id]/messages` с `body`, `clientId`; при ошибке сохранять текст, показывать сообщение и давать повторить с тем же `clientId`;
- 403 → обновить доступность из `GET /api/support/availability` и показать офлайн-блок (или скрыть виджет, если чат выключили); 429 → «Слишком много сообщений, попробуйте позже»; 503 при выборе заказа → «Не удалось проверить заказ. Повторите или выберите общий вопрос»;
- опрос открытого окна `GET /api/support/conversation` каждые 2500 мс, только пока окно открыто и `document.visibilityState === "visible"`; после отправки — сразу; из каждого ответа обновлять `availability`; если пришло `enabled: false` — закрыть окно и скрыть кнопку; если `available: false` — переключить форму на офлайн-блок, если `true` — вернуть форму; таймеры и `AbortController` чистить;
- закрытый диалог: сообщения видны, поле ввода заменено на «Диалог закрыт» и кнопку «Начать новый диалог» (сброс к форме первого сообщения);
- сообщения выводить как обычный текст с `whitespace-pre-wrap`, без `dangerouslySetInnerHTML`; исходящие — справа, входящие — слева; ответы администратора подписаны «Поддержка».

- [ ] **Step 2: Подключить виджет**

В `src/app/layout.tsx` после `<Toaster />` добавить `<SupportWidget />`.

- [ ] **Step 3: Проверить типы и вручную**

Run: `bun run typecheck`
Run: `bun run dev`
Проверить в браузере: по умолчанию чат выключен — кнопки нет; включить чат в админке на все сутки — кнопка появилась без перезагрузки в течение минуты; гость начинает чат, перезагружает страницу — история на месте; вошедший выбирает заказ и видит его номер; мобильная ширина; закрытие по Esc; при `?admin=1` виджет скрыт; выключить чат в админке — кнопка исчезает; сузить расписание так, чтобы сейчас было вне интервала — открытый виджет показывает офлайн-блок с расписанием и не отправляет сообщения, при возврате в интервал форма появляется.

- [ ] **Step 4: Commit**

```bash
git add src/components/shop/support-widget.tsx src/app/layout.tsx
git commit -m "feat: add storefront support chat widget"
```

---

### Task 8: Раздел «Поддержка» в админке и deep link

**Files:**
- Create: `src/components/shop/admin/support-tab.tsx`
- Create: `src/components/shop/admin/support-conversation.tsx`
- Modify: `src/components/shop/admin/admin-panel.tsx`

**Interfaces:**
- Потребляет: админские маршруты Task 6 (включая `GET`/`PATCH /api/admin/support/settings`).
- `SupportTab` читает из `window.location.hash` id вида `#support-<conversationId>` и открывает этот диалог.
- `SupportSettingsPanel` (в `support-tab.tsx` или отдельный небольшой компонент рядом): форма настроек доступности.

- [ ] **Step 1: Реализовать `support-conversation.tsx`**

Пропсы `{ conversationId: string; onChanged: () => void }`. Загружает detail; показывает сообщения, блок заказа (номер, статус, сумма, позиции; при `orderUnavailable` — «Детали заказа временно недоступны»), форму ответа (Ctrl+Enter — отправить), кнопку «Закрыть»/«Открыть». После открытия detail вызывает `POST .../read`; после ответа/смены статуса — `onChanged()`. Опрос detail раз в 2500 мс, пока вкладка видима; очистка таймера и `AbortController`. При 409 показывать «Диалог закрыт».

- [ ] **Step 2: Реализовать `support-tab.tsx`**

Настройки доступности (над списком): при монтировании `GET /api/admin/support/settings`; чекбокс «Чат поддержки включён»; по строке на каждый день недели (`Пн`…`Вс`): чекбокс «Выходной» (инверсия `enabled`) и два `<input type="time">` для `start`/`end`, недоступные для выходного; кнопка «Сохранить» — `PATCH /api/admin/support/settings` с `{ enabled, schedule: { timezone: "Europe/Moscow", days } }`; показывать текущее состояние из ответа («Сейчас доступен» / «Сейчас недоступен») и `scheduleText`; клиентская проверка `start < end` и ошибка сервера (400) текстом под формой; во время сохранения кнопка disabled. После успешного сохранения обновить состояние из ответа.

Список: фильтр «Открытые»/«Все», номер заказа или имя, последнее сообщение, бейдж непрочитанных. Опрос списка раз в 4000 мс. Слева список, справа выбранный диалог; на узком экране — по очереди. При монтировании взять id из hash и выбрать его, если диалог существует.

- [ ] **Step 3: Встроить вкладку и deep link**

В `admin-panel.tsx`:

- добавить `TabsTrigger value="support"` с текстом «Поддержка» и `TabsContent value="support"` с `<SupportTab />`;
- сделать вкладки управляемыми: состояние `tab`, начальное значение — `"support"`, если `window.location.hash.startsWith("#support")`, иначе `"products"`; `Tabs value={tab} onValueChange={setTab}`;
- переданный вкладке `defaultValue="products"` больше не нужен, если используется `value`.

- [ ] **Step 4: Проверить типы и вручную**

Run: `bun run typecheck`
Run: `bun run dev`
Открыть чат от гостя и от пользователя с заказом; проверить: список, непрочитанные, ответ из админки доходит до виджета, состав заказа виден, закрытие блокирует отправку, ссылка `/?admin=1#support-<id>` открывает нужный диалог, ответ из Telegram появляется в админке. Проверить настройки: включить чат — виджет появляется; сузить расписание — виджет показывает офлайн-блок; ввести `end <= start` — форма не сохраняет и показывает ошибку; выключить — виджет скрывается.

- [ ] **Step 5: Commit**

```bash
git add src/components/shop/admin/support-tab.tsx src/components/shop/admin/support-conversation.tsx src/components/shop/admin/admin-panel.tsx
git commit -m "feat: add support inbox to admin panel"
```

---

### Task 9: Документация, финальная проверка и выпуск

**Files:**
- Modify: `docs/production-deploy.md` (раздел Telegram-бота)
- Modify: `.env.example` (если ещё не вошло в Task 5)

- [ ] **Step 1: Дополнить документацию**

В разделе Telegram-бота описать: `TELEGRAM_SUPPORT_CHAT_ID`, закрытая группа с темами, бот — администратор с правом управления темами, без него сообщения поддержки остаются только в админке; второй экземпляр бота с тем же токеном запускать нельзя. Отдельный systemd-юнит не нужен — используется существующий `catalog-telegram-bot.service`. Добавить про доступность чата: по умолчанию выключен, включается и настраивается в админке во вкладке «Поддержка» (московское время, интервалы внутри суток, по умолчанию Пн–Пт 10:00–19:00); при миграции web/бот остановить перед `prisma migrate deploy`. В чек-лист выпуска добавить обновление политики конфиденциальности (переписка и данные заказа передаются в Telegram в ограниченном объёме).

- [ ] **Step 2: Полный прогон тестов**

Run: `bun run test:site`
Run: `bun run typecheck`
Run: `bun run lint`
Expected: все тесты PASS, ошибок типов и линта нет.

- [ ] **Step 3: Ручной сценарий приёмки**

На `bun run dev` + `bun run telegram:bot`:

1. Гость создаёт диалог, получает ответ из Telegram, перезагружает страницу — история на месте.
2. Вошедший покупатель выбирает заказ: в теме Telegram есть номер, статус и сумма, позиций нет; в админке виден состав.
3. Ответ из админки приходит в тему Telegram; ответ из темы — в виджет; дублей нет.
4. Остановить бота: сообщение покупателя сохраняется, ответ из админки работает, после запуска бота новые сообщения снова зеркалируются.
5. Закрыть диалог в админке: отправка из виджета блокируется, в Telegram ответ в тему не добавляет сообщение.
6. Подставить чужой `orderId` и чужой id диалога через API — 400/404, данные не раскрыты.
7. Доступность: при выключенном чате кнопки виджета нет, `POST /api/support/conversations` и `.../messages` возвращают 403; включить чат с расписанием, включающим текущее московское время, — кнопка появляется в течение минуты, чат работает; сузить расписание мимо текущего времени — виджет показывает офлайн-блок и расписание, публичные POST → 403, история читается; выключить чат — кнопка исчезает без перезагрузки; после перезапуска сервера настройки сохраняются.

- [ ] **Step 4: Commit**

```bash
git add docs/production-deploy.md .env.example
git commit -m "docs: document support Telegram group setup"
```

## Self-Review

- Покрытие spec: гости, пользователи, заказы, админка, Telegram-темы, ответы из Telegram, закрытие, rate limit, доступность чата (вкл/выкл, расписание, офлайн-режим), deep link, документация — у всех есть задачи.
- Повторных имён нет: `mirrorSupportMessage`, `receiveTelegramAdminMessage`, `getSupportSettings`/`saveSupportSettings`, DTO и маршруты совпадают между задачами.
- Открытые вопросы spec не содержит; всё, что не входит в MVP, перечислено в разделе «Не входит».
