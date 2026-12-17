# Telegram-уведомления и админка заказов — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Поле «Телеграм» в ЛК с привязкой через бота, уведомления покупателю о статусах заказа и администратору о новых заказах, полноценная админка заказов со сменой статуса.

**Architecture:** Telegram-бот работает отдельным процессом на long polling (`scripts/telegram-bot.ts`) и пишет привязку в ту же SQLite через Prisma. Сайт отправляет сообщения прямым вызовом Bot API с мягким сбоем (заказ не ломается). Привязка — одноразовый токен на `User` + deep-link `t.me/<bot>?start=<token>`, один чат уникален для одного аккаунта. Статусы заказа фиксированы списком из 5 значений, меняются в новой вкладке админки «Заказы».

**Tech Stack:** Next.js App Router, TypeScript strict, Prisma + SQLite, Better Auth (сессии покупателя), cookie-админка (`km_admin`), zod, Vitest (`tests/site`), bun.

**Spec:** `docs/superpowers/specs/2026-12-17-telegram-notifications-order-admin-design.md`

## Global Constraints

- Статусы: ровно `new | paid | shipped | ready | cancelled`; неизвестные старые значения в БД отображаются как есть и не ломают UI.
- Один Telegram-чат привязан ровно к одному `User` (`telegramChatId String? @unique`).
- Сбой Telegram никогда не ломает создание заказа или смену статуса: отправка всегда soft-fail.
- Секреты только в `.env` / `.env.example` (имена без значений); в коде, тестах и документации значений нет.
- `TELEGRAM_*` поля не добавляются в `additionalFields` Better Auth: клиент не может писать их через `updateUser`.
- Тесты сайта гоняют настоящие миграции на временной БД (`tests/setup.ts`) и блокируют сеть, кроме localhost: любой fetch к Telegram в тестах уронил бы тест.
- Валидация внешних данных — zod; ошибки API — JSON `{ error }` с осмысленным кодом.

## Review Focus

1. Telegram недоступен или токен не задан → заказ всё равно создаётся, статус меняется (Task 3, 5).
2. Тот же чат привязывают к другому аккаунту → старая привязка снимается, уведомления не уходят чужому (Task 6).
3. Просроченный или неизвестный токен привязки → бот отвечает «создайте новую ссылку» и не падает (Task 6).
4. Гостевой заказ (`userId = null`) → уведомление покупателю не отправляется, ошибки нет (Task 3).
5. Заказ со старым неизвестным статусом → админка показывает сырое значение, не падает (Task 1, 5).
6. `/start` без токена не включает уведомления повторно у аккаунта, который их выключил (Task 6).

---

### Task 1: Схема User + статусы заказов

**Files:**
- Modify: `prisma/schema.prisma` (модель `User`, ~строка 223)
- Create: `src/lib/order-status.ts`
- Test: `tests/site/order-status.test.ts`

**Interfaces:**
- Produces: `ORDER_STATUSES`, `OrderStatus`, `ORDER_STATUS_LABELS`, `isOrderStatus(value: unknown): value is OrderStatus`, `orderStatusLabel(value: string): string` — ими пользуются Tasks 3–6.

- [ ] **Step 1: Написать падающий тест**

```ts
// tests/site/order-status.test.ts
import { describe, expect, it } from "vitest";
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  isOrderStatus,
  orderStatusLabel,
} from "@/lib/order-status";

describe("order-status", () => {
  it("ровно пять статусов, у каждого есть метка", () => {
    expect([...ORDER_STATUSES]).toEqual(["new", "paid", "shipped", "ready", "cancelled"]);
    for (const status of ORDER_STATUSES) expect(ORDER_STATUS_LABELS[status]).toBeTruthy();
  });

  it("isOrderStatus отсекает мусор", () => {
    expect(isOrderStatus("paid")).toBe(true);
    expect(isOrderStatus("delivered")).toBe(false);
    expect(isOrderStatus(42)).toBe(false);
    expect(isOrderStatus(null)).toBe(false);
  });

  it("неизвестный старый статус показывается как есть", () => {
    expect(orderStatusLabel("paid")).toBe("Оплачен");
    expect(orderStatusLabel("legacy_value")).toBe("legacy_value");
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `bun run test:site -- tests/site/order-status.test.ts`
Expected: FAIL — модуль `@/lib/order-status` не найден.

- [ ] **Step 3: Реализовать `src/lib/order-status.ts`**

```ts
export const ORDER_STATUSES = ["new", "paid", "shipped", "ready", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: "Заказ оформлен",
  paid: "Оплачен",
  shipped: "Отправлен",
  ready: "Готов к выдаче",
  cancelled: "Отменён",
};

export function isOrderStatus(value: unknown): value is OrderStatus { … }
export function orderStatusLabel(value: string): string { … } // fallback: само значение
```

- [ ] **Step 4: Убедиться, что тест проходит**

Run: `bun run test:site -- tests/site/order-status.test.ts`
Expected: PASS (3 теста).

- [ ] **Step 5: Добавить поля в модель `User` и миграцию**

В `prisma/schema.prisma`, в модель `User` после `birthday`:

```prisma
  // Telegram: привязка и уведомления (пишет только сервер)
  telegramChatId        String?   @unique
  telegramUsername      String    @default("")
  telegramNotifications Boolean   @default(false)
  telegramLinkToken     String    @default("")
  telegramLinkExpiresAt DateTime?
```

Run: `bun run db:migrate` (имя миграции `telegram_notifications`), затем `bun run db:generate`.
Expected: создана папка `prisma/migrations/<timestamp>_telegram_notifications/`, клиент Prisma перегенерирован.

- [ ] **Step 6: Коммит**

```bash
git add prisma tests/site/order-status.test.ts src/lib/order-status.ts
git commit -m "feat: статусы заказов и Telegram-поля пользователя"
```

---

### Task 2: Telegram-библиотека (чистые функции)

**Files:**
- Create: `src/lib/telegram.ts`
- Test: `tests/site/telegram.test.ts`

**Interfaces:**
- Consumes: `orderStatusLabel` из Task 1.
- Produces:
  - `telegramConfigured(): boolean`
  - `sendTelegramMessage(chatId: string, text: string): Promise<boolean>` — никогда не бросает.
  - `formatRub(total: number): string`
  - `orderStatusMessage(order: { number: string; total: number }, status: string): string`
  - `adminNewOrderMessage(order: { number: string; total: number; customerName: string; phone: string; delivery: string; itemsCount: number }): string`
  - `parseTelegramCommand(text: string): TelegramCommand`, `type TelegramCommand = { command: "start"; token?: string } | { command: "stop" } | { command: "unknown" }`

- [ ] **Step 1: Написать падающий тест**

```ts
// tests/site/telegram.test.ts
import { describe, expect, it } from "vitest";
import {
  adminNewOrderMessage,
  formatRub,
  orderStatusMessage,
  parseTelegramCommand,
  sendTelegramMessage,
  telegramConfigured,
} from "@/lib/telegram";

describe("telegram", () => {
  it("сумма в рублях с разделителями ru-RU", () => {
    expect(formatRub(4990)).toBe("4\u00A0990\u00A0₽");
  });

  it("сообщение покупателю содержит номер, статус и сумму", () => {
    const text = orderStatusMessage({ number: "КМ-123456", total: 4990 }, "shipped");
    expect(text).toContain("КМ-123456");
    expect(text).toContain("Отправлен");
    expect(text).toContain(formatRub(4990));
  });

  it("сообщение админу о новом заказе: покупатель, телефон, доставка, позиции", () => {
    const text = adminNewOrderMessage({
      number: "КМ-123456",
      total: 4990,
      customerName: "Иван",
      phone: "+7 999 123-45-67",
      delivery: "pickup",
      itemsCount: 3,
    });
    expect(text).toContain("КМ-123456");
    expect(text).toContain("Иван");
    expect(text).toContain("+7 999 123-45-67");
    expect(text).toContain("самовывоз");
    expect(text).toContain("3");
  });

  it("разбор команд /start и /stop", () => {
    expect(parseTelegramCommand("/start abc123")).toEqual({ command: "start", token: "abc123" });
    expect(parseTelegramCommand("/start")).toEqual({ command: "start" });
    expect(parseTelegramCommand("/start@kukla_bot abc123")).toEqual({ command: "start", token: "abc123" });
    expect(parseTelegramCommand("/stop")).toEqual({ command: "stop" });
    expect(parseTelegramCommand("привет")).toEqual({ command: "unknown" });
    expect(parseTelegramCommand("")).toEqual({ command: "unknown" });
  });

  it("без токена бота отправка не выполняется", async () => {
    const previous = process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect(telegramConfigured()).toBe(false);
    await expect(sendTelegramMessage("1", "test")).resolves.toBe(false);
    if (previous !== undefined) process.env.TELEGRAM_BOT_TOKEN = previous;
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `bun run test:site -- tests/site/telegram.test.ts`
Expected: FAIL — модуль `@/lib/telegram` не найден.

- [ ] **Step 3: Реализовать `src/lib/telegram.ts`**

Сигнатуры из блока Interfaces. Ключевые решения: `sendTelegramMessage` берёт токен из `process.env.TELEGRAM_BOT_TOKEN`, POST на `https://api.telegram.org/bot<token>/sendMessage` с `{ chat_id, text, disable_web_page_preview: true }`, оборачивает весь вызов в try/catch и логирует ошибку через `console.error`; `formatRub` — `new Intl.NumberFormat("ru-RU").format(total) + " ₽"`; `adminNewOrderMessage` переводит `delivery`: `pickup` → «самовывоз», иначе «доставка»; `parseTelegramCommand` режет строку по пробелам, снимает `@username` с первой команды.

- [ ] **Step 4: Убедиться, что тест проходит**

Run: `bun run test:site -- tests/site/telegram.test.ts`
Expected: PASS (5 тестов).

- [ ] **Step 5: Коммит**

```bash
git add src/lib/telegram.ts tests/site/telegram.test.ts
git commit -m "feat: Telegram Bot API и тексты уведомлений"
```

---

### Task 3: Уведомления из БД + крючок при создании заказа

**Files:**
- Create: `src/lib/telegram-notify.ts`
- Modify: `src/app/api/orders/route.ts:188-205` (после успешной транзакции, перед ответом)

**Interfaces:**
- Consumes: `sendTelegramMessage`, `orderStatusMessage`, `adminNewOrderMessage` (Task 2); `OrderStatus` (Task 1).
- Produces:
  - `notifyCustomerOrderStatus(order: { userId: string | null; number: string; total: number }, status: OrderStatus): Promise<boolean>`
  - `notifyAdminNewOrder(order: { number: string; total: number; customerName: string; phone: string; delivery: string; itemsCount: number }): Promise<boolean>`

- [ ] **Step 1: Реализовать `src/lib/telegram-notify.ts`**

`notifyCustomerOrderStatus`: при `userId = null` → `false`; `db.user.findUnique` c `select: { telegramChatId: true, telegramNotifications: true }`; отправлять только если оба заданы, иначе `false`. `notifyAdminNewOrder`: chatId из `process.env.TELEGRAM_ADMIN_CHAT_ID`, пусто → `false`.

- [ ] **Step 2: Подключить в `POST /api/orders`**

После транзакции и перед `return NextResponse.json(...)`:

```ts
// Уведомления в Telegram не задерживают ответ и не ломают заказ (soft-fail)
void Promise.allSettled([
  notifyCustomerOrderStatus({ userId, number: order.number, total: order.total }, "new"),
  notifyAdminNewOrder({
    number: order.number, total: order.total, customerName, phone,
    delivery, itemsCount: count,
  }),
]);
```

- [ ] **Step 3: Проверить, что существующие тесты заказов проходят**

Run: `bun run test:site -- tests/site/orders-shipper.test.ts`
Expected: PASS. Сетевой guard в `tests/setup.ts` доказывает, что при не заданных `TELEGRAM_*` запросов к Telegram нет.

- [ ] **Step 4: Коммит**

```bash
git add src/lib/telegram-notify.ts src/app/api/orders/route.ts
git commit -m "feat: уведомления о заказе в Telegram при оформлении"
```

---

### Task 4: API личного кабинета + диалог «Телеграм»

**Files:**
- Create: `src/app/api/account/telegram/route.ts`
- Modify: `src/components/shop/account-page.tsx` (тип `settingsDialog` ~строка 314, `openSettingsDialog` ~строка 886, заглушка «Телеграм» ~строки 1390-1395, новые диалоги рядом с диалогом телефона)

**Interfaces:**
- Consumes: сессия Better Auth (`auth.api.getSession`), `db.user` (поля Task 1).
- Produces HTTP API: `GET` → `{ linked: boolean; username: string; notifications: boolean }`; `POST` → `{ url: string }` (deep-link, 503 если нет `TELEGRAM_BOT_USERNAME`); `PATCH { notifications: boolean }`; `DELETE`.

- [ ] **Step 1: Реализовать `src/app/api/account/telegram/route.ts`**

`export const runtime = "nodejs"` и `dynamic = "force-dynamic"`. Все методы начинаются с проверки сессии (как `src/app/api/account/orders/route.ts`): нет сессии → 401 `{ error: "Требуется вход" }`. `POST` генерирует токен `crypto.randomBytes(16).toString("base64url")`, пишет `telegramLinkToken` и `telegramLinkExpiresAt = now + 15 мин`, возвращает `{ url: \`https://t.me/${process.env.TELEGRAM_BOT_USERNAME}?start=${token}\` }`. `PATCH` валидирует тело zod (`notifications: z.boolean()`), без привязки → 400 `{ error: "Сначала подключите Телеграм" }`. `DELETE` очищает `telegramChatId: null, telegramUsername: "", telegramNotifications: false, telegramLinkToken: "", telegramLinkExpiresAt: null`. Ответы `cache-control: no-store`, `chatId` наружу не отдаётся.

- [ ] **Step 2: Подключить UI в `account-page.tsx`**

- В union `settingsDialog` добавить `"telegram"`.
- Новое состояние: `telegram: { linked: boolean; username: string; notifications: boolean } | null`, `telegramUrl: string`, `telegramBusy: boolean`, `telegramMessage: string | null`, `telegramError: string | null`; `loadTelegram()` — GET.
- `openSettingsDialog("telegram")`: сброс сообщений и `loadTelegram()`.
- Строка в «Обо мне» вместо заглушки: не привязан → описание «Не подключён», действие «Подключить»; привязан → `@username · уведомления включены/выключены` (без username — «Телеграм подключён»), действие «Изменить».
- Диалог «Телеграм»: кнопка «Подключить Телеграм» (POST, затем `window.open(url, "_blank", "noopener")`), подсказка «Нажмите Start в боте, затем „Проверить"» и кнопка «Проверить» (повторный GET); после привязки — `Switch` «Уведомления о заказах» (PATCH при переключении) и кнопка «Отвязать» (DELETE). Ошибки/успех показывать абзацами `role="alert"` / `role="status"`, как в соседних диалогах.

- [ ] **Step 3: Проверка типов**

Run: `bun run typecheck`
Expected: без ошибок (вторая часть — importer — тоже).

- [ ] **Step 4: Ручная проверка в dev**

`bun run dev`, войти в ЛК → «Обо мне» → «Телеграм»: без `TELEGRAM_BOT_USERNAME` кнопка подключения показывает ошибку «Телеграм не настроен», без падения страницы.

- [ ] **Step 5: Коммит**

```bash
git add src/app/api/account/telegram/route.ts src/components/shop/account-page.tsx
git commit -m "feat: привязка Telegram в личном кабинете"
```

---

### Task 5: Админка заказов

**Files:**
- Create: `src/app/api/admin/orders/route.ts`
- Create: `src/app/api/admin/orders/[id]/route.ts`
- Create: `src/components/shop/admin/orders-tab.tsx`
- Modify: `src/components/shop/admin/admin-panel.tsx` (импорты и `TabsList`/`TabsContent` ~строки 335-650)
- Test: `tests/site/orders-admin-api.test.ts`

**Interfaces:**
- Consumes: `requireAdmin` (`@/lib/admin-auth`), `db.order`, `ORDER_STATUSES`/`isOrderStatus` (Task 1), `notifyCustomerOrderStatus` (Task 3).
- Produces HTTP API: `GET /api/admin/orders?status=&q=` → `{ orders: (Order & { items: OrderItem[] })[] }`; `PATCH /api/admin/orders/[id]` тело `{ status: OrderStatus }` → `{ order }` (400 неверный статус, 404 заказ не найден, 401/403 без админской cookie).

- [ ] **Step 1: Написать падающий тест API**

```ts
// tests/site/orders-admin-api.test.ts
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";
import { GET } from "@/app/api/admin/orders/route";
import { PATCH } from "@/app/api/admin/orders/[id]/route";

const ADMIN_HEADERS = {
  origin: "http://localhost:3000",
  host: "localhost:3000",
  cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}`,
};

async function createOrder(): Promise<string> {
  const order = await db.order.create({
    data: {
      number: `КМ-${Math.floor(100000 + Math.random() * 900000)}`,
      cartId: "test-cart",
      customerName: "Иван",
      phone: "+7 999 123-45-67",
      total: 4990,
    },
    select: { id: true },
  });
  return order.id;
}

describe("админка заказов API", () => {
  it("PATCH меняет статус", async () => {
    const id = await createOrder();
    const request = new NextRequest(`http://localhost:3000/api/admin/orders/${id}`, {
      method: "PATCH",
      headers: { ...ADMIN_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ status: "shipped" }),
    });
    const response = await PATCH(request, { params: Promise.resolve({ id }) });
    expect(response.status).toBe(200);
    expect((await db.order.findUnique({ where: { id } }))?.status).toBe("shipped");
  });

  it("PATCH: неизвестный статус → 400", async () => {
    const id = await createOrder();
    const request = new NextRequest(`http://localhost:3000/api/admin/orders/${id}`, {
      method: "PATCH",
      headers: { ...ADMIN_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ status: "delivered" }),
    });
    const response = await PATCH(request, { params: Promise.resolve({ id }) });
    expect(response.status).toBe(400);
  });

  it("PATCH без админской cookie → 401", async () => {
    const id = await createOrder();
    const request = new NextRequest(`http://localhost:3000/api/admin/orders/${id}`, {
      method: "PATCH",
      headers: { origin: "http://localhost:3000", host: "localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ status: "paid" }),
    });
    const response = await PATCH(request, { params: Promise.resolve({ id }) });
    expect(response.status).toBe(401);
  });

  it("GET отдаёт список заказов с позициями", async () => {
    const id = await createOrder();
    const request = new NextRequest("http://localhost:3000/api/admin/orders", { headers: ADMIN_HEADERS });
    const response = await GET(request);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.orders.some((order: { id: string }) => order.id === id)).toBe(true);
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `bun run test:site -- tests/site/orders-admin-api.test.ts`
Expected: FAIL — маршруты не существуют.

- [ ] **Step 3: Реализовать `GET /api/admin/orders`**

`requireAdmin(request)` первым; `status` из query валидируется `isOrderStatus` (неизвестный игнорируется); `q` фильтрует `OR` по `number`, `customerName`, `phone` (`contains`); `orderBy: { createdAt: "desc" }`, `take: 200`, `include: { items: true }`.

- [ ] **Step 4: Реализовать `PATCH /api/admin/orders/[id]`**

`requireAdmin`; `const { id } = await params`; тело zod `z.object({ status: z.enum(ORDER_STATUSES) })` → 400; `db.order.findUnique` → 404; если статус изменился — `db.order.update` и `await notifyCustomerOrderStatus({ userId, number, total }, status)`; ответ `{ order }`.

- [ ] **Step 5: Убедиться, что тест проходит**

Run: `bun run test:site -- tests/site/orders-admin-api.test.ts`
Expected: PASS (4 теста).

- [ ] **Step 6: Компонент вкладки `orders-tab.tsx` + подключение в `admin-panel.tsx`**

`"use client"`. Состояние: `orders: AdminOrder[] | null`, `error: boolean`, `query`, `statusFilter: "all" | OrderStatus`, `selected: AdminOrder | null`, `draftStatus: OrderStatus`, `saving`. `load()` — GET с `URLSearchParams`; перезагрузка при смене фильтра и по отправке поиска. Таблица (компоненты `Table`): номер, дата (`toLocaleDateString("ru-RU")`), покупатель, телефон, сумма (`formatPrice` из `../utils`), доставка, чип статуса (`orderStatusLabel` + цвета: new — красный, paid — зелёный, shipped — синий, ready — янтарный, cancelled — серый), позиций. Клик по строке открывает `Dialog` с позициями, адресом, оплатой, комментарием, email и `Select` статуса + кнопка «Сохранить статус» (PATCH, затем `toast` и `load()`). В `admin-panel.tsx`: `<TabsTrigger value="orders">Заказы</TabsTrigger>` и `<TabsContent value="orders" className="mt-5"><OrdersTab /></TabsContent>`.

- [ ] **Step 7: Проверка типов + ручная проверка**

Run: `bun run typecheck`, затем `bun run dev` → `/?admin=1` → вкладка «Заказы»: список, поиск, фильтр, смена статуса.

- [ ] **Step 8: Коммит**

```bash
git add src/app/api/admin/orders src/components/shop/admin/orders-tab.tsx src/components/shop/admin/admin-panel.tsx tests/site/orders-admin-api.test.ts
git commit -m "feat: админка заказов со сменой статуса"
```

---

### Task 6: Telegram-бот (long polling)

**Files:**
- Create: `src/lib/telegram-link.ts`
- Create: `scripts/telegram-bot.ts`
- Test: `tests/site/telegram-link.test.ts`
- Modify: `package.json` (scripts)

**Interfaces:**
- Consumes: `sendTelegramMessage`, `parseTelegramCommand` (Task 2), `db.user` (Task 1).
- Produces: `linkTelegramChat(input: { token: string; chatId: string; username: string }): Promise<"linked" | "expired">`; `unsubscribeTelegramChat(chatId: string): Promise<number>`. `src/lib/telegram-link.ts` импортирует базу относительно (`./db`), чтобы бот мог запускать его из `scripts/` под bun без alias `@/`.

- [ ] **Step 1: Написать падающий тест привязки**

```ts
// tests/site/telegram-link.test.ts
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { linkTelegramChat, unsubscribeTelegramChat } from "@/lib/telegram-link";

async function createUser(overrides: Record<string, unknown> = {}) {
  return db.user.create({
    data: {
      id: `tg-${Math.floor(Math.random() * 1e12)}`,
      name: "Тест",
      email: `tg-${Math.floor(Math.random() * 1e12)}@test.local`,
      emailVerified: true,
      ...overrides,
    },
  });
}

describe("telegram-link", () => {
  it("привязывает чат по токену и включает уведомления", async () => {
    const user = await createUser({
      telegramLinkToken: "token-a",
      telegramLinkExpiresAt: new Date(Date.now() + 60_000),
    });
    expect(await linkTelegramChat({ token: "token-a", chatId: "chat-1", username: "buyer" })).toBe("linked");
    const updated = await db.user.findUnique({ where: { id: user.id } });
    expect(updated?.telegramChatId).toBe("chat-1");
    expect(updated?.telegramNotifications).toBe(true);
    expect(updated?.telegramLinkToken).toBe("");
  });

  it("перепривязка того же чата снимает его со старого аккаунта", async () => {
    const oldUser = await createUser({ telegramChatId: "chat-2", telegramUsername: "old", telegramNotifications: true });
    const user = await createUser({
      telegramLinkToken: "token-b",
      telegramLinkExpiresAt: new Date(Date.now() + 60_000),
    });
    expect(await linkTelegramChat({ token: "token-b", chatId: "chat-2", username: "new" })).toBe("linked");
    const old = await db.user.findUnique({ where: { id: oldUser.id } });
    expect(old?.telegramChatId).toBeNull();
    expect(old?.telegramNotifications).toBe(false);
    expect((await db.user.findUnique({ where: { id: user.id } }))?.telegramChatId).toBe("chat-2");
  });

  it("просроченный токен → expired, ничего не меняется", async () => {
    await createUser({
      telegramLinkToken: "token-c",
      telegramLinkExpiresAt: new Date(Date.now() - 60_000),
    });
    expect(await linkTelegramChat({ token: "token-c", chatId: "chat-3", username: "" })).toBe("expired");
    expect(await db.user.findFirst({ where: { telegramChatId: "chat-3" } })).toBeNull();
  });

  it("/stop выключает уведомления, привязка остаётся", async () => {
    await createUser({ telegramChatId: "chat-4", telegramNotifications: true });
    expect(await unsubscribeTelegramChat("chat-4")).toBe(1);
    const user = await db.user.findFirst({ where: { telegramChatId: "chat-4" } });
    expect(user?.telegramNotifications).toBe(false);
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `bun run test:site -- tests/site/telegram-link.test.ts`
Expected: FAIL — модуль `@/lib/telegram-link` не найден.

- [ ] **Step 3: Реализовать `src/lib/telegram-link.ts`**

`linkTelegramChat`: найти пользователя по `telegramLinkToken` и неистёкшему сроку → иначе `"expired"`. В `db.$transaction` сначала `updateMany` по `telegramChatId = chatId` и `id != user.id` (очистить старую привязку), затем `update` текущего пользователя (`telegramChatId`, `telegramUsername`, `telegramNotifications: true`, токен и срок — пусто) → `"linked"`. `unsubscribeTelegramChat`: `updateMany({ where: { telegramChatId: chatId }, data: { telegramNotifications: false } })` → число обновлённых.

- [ ] **Step 4: Убедиться, что тест проходит**

Run: `bun run test:site -- tests/site/telegram-link.test.ts`
Expected: PASS (4 теста).

- [ ] **Step 5: Реализовать `scripts/telegram-bot.ts`**

Импорты только относительные (`../src/lib/telegram`, `../src/lib/telegram-link`) и `@prisma/client` для `getUpdates` не нужен отдельный клиент — база внутри `telegram-link`. Нет `TELEGRAM_BOT_TOKEN` → `console.error` + `process.exit(1)`. Цикл: `getUpdates` (`offset`, `timeout: 30`, `allowed_updates: ["message"]`) через локальный `api()` с try/catch; при ошибке пауза 3 с и повтор. Обработка `message`:

- `/start <token>`: `await linkTelegramChat({ token, chatId, username: from.username ?? "" })`; `"expired"` → ответ «Ссылка устарела — создайте новую в личном кабинете.»; `"linked"` → «Готово ✅ Уведомления о заказах включены. Отключить: /stop».
- `/start` без токена: ответ с адресом `BETTER_AUTH_URL ?? "http://localhost:3000"` и `chat id` (нужен владельцу для `TELEGRAM_ADMIN_CHAT_ID`), уведомления не трогаются.
- `/stop`: `await unsubscribeTelegramChat(chatId)`; ответ «Уведомления выключены. Включить снова: /start или в личном кабинете.»

`offset = update.update_id + 1` после каждого апдейта; ошибки одного сообщения логируются и не останавливают цикл.

- [ ] **Step 6: Добавить скрипт в `package.json`**

```json
"telegram:bot": "bun scripts/telegram-bot.ts"
```

- [ ] **Step 7: Проверить поведение без токена**

Run: `bun run telegram:bot` (при пустом `TELEGRAM_BOT_TOKEN` в `.env`)
Expected: сообщение об ошибке и код выхода 1.

- [ ] **Step 8: Проверка с реальным ботом (после того как владелец заполнит `.env`)**

`bun run telegram:bot`, в ЛК сгенерировать ссылку, нажать Start в боте: в ЛК после «Проверить» появляется `@username`, в боте приходит «Готово ✅». Оформить тестовый заказ → приходят уведомления покупателю и админу (если `TELEGRAM_ADMIN_CHAT_ID` задан). Сменить статус в админке → приходит уведомление.

- [ ] **Step 9: Коммит**

```bash
git add src/lib/telegram-link.ts scripts/telegram-bot.ts package.json tests/site/telegram-link.test.ts
git commit -m "feat: Telegram-бот магазина (long polling)"
```

---

### Task 7: Переменные окружения, документация деплоя, финальная проверка

**Files:**
- Modify: `.env.example`
- Modify: `docs/production-deploy.md`

- [ ] **Step 1: Добавить в `.env.example` (только имена и комментарии)**

```text
# Telegram-бот магазина (scripts/telegram-bot.ts). Токен создаётся у @BotFather.
TELEGRAM_BOT_TOKEN=
# Username бота без @ (для ссылки t.me/<bot> в личном кабинете).
TELEGRAM_BOT_USERNAME=
# Чат администратора для уведомлений о новых заказах. Свой id бот пришлёт по /start.
TELEGRAM_ADMIN_CHAT_ID=
```

- [ ] **Step 2: Описать бота в `docs/production-deploy.md`**

Раздел «Telegram-бот»: переменные хранятся в `/etc/catalog/*.env` (права 600), systemd-юнит `catalog-telegram-bot.service` с `WorkingDirectory` репозитория, `ExecStart=/usr/bin/bun run telegram:bot`, `Restart=always`, `EnvironmentFile`; один токен бота нельзя запускать одновременно в dev и prod.

- [ ] **Step 3: Финальная проверка**

Run: `bun run typecheck && bun run test:site && bun run lint`
Expected: всё без ошибок.

- [ ] **Step 4: Коммит**

```bash
git add .env.example docs/production-deploy.md
git commit -m "docs: переменные Telegram и запуск бота в production"
```
