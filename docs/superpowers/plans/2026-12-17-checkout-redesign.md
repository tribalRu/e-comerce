# Оформление заказа по референсу: план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Перестроить страницу `?checkout=1` в двухколоночный макет по референсу Target Checkout (адаптированный под наши данные) и убрать формулировку «Курьером» из интерфейса.

**Architecture:** Всё в одном компоненте `CheckoutDialog` (page-режим): форма становится сеткой `lg:grid-cols-[1fr_360px]`; слева карточки-секции «Корзина», «Получатель и адрес», «Оплата»; справа липкая «Сводка заказа» с кнопкой подтверждения. Данные — существующие `CartApi` и `/api/orders`; контракт API не меняется (`delivery: "courier" | "pickup"` остаётся).

**Tech Stack:** Next.js App Router, TypeScript strict, Tailwind, lucide-react, next/image.

**Spec:** `docs/superpowers/specs/2026-12-17-checkout-redesign-design.md`

## Global Constraints

- Не менять API заказов, схему БД и значения `delivery` (`"courier"` = доставка транспортной компанией).
- Никаких новых зависимостей и никаких новых сущностей (промокоды, подарочные карты, налоги).
- Русский интерфейс, фирменный красный `#CC0000`.
- Валидация формы и экран успеха сохраняются.
- Компонентных тестов в проекте нет (тесты сайта — контрактные, по API): проверка UI — `bun run typecheck`, `bun run lint`, `bun run test:site` и визуальный осмотр.

## Review Focus

- Пустая корзина: кнопка подтверждения disabled, сводка не падает на нулях.
- Самовывоз: поле адреса скрыто, доставка в сводке «Бесплатно», сохранённый ПВЗ не теряется.
- Ошибки валидации: сообщения под полями имени/телефона/адреса остаются и не ломают сетку.
- Сохранённый адрес: выбор подставляет имя/телефон/адрес и не перетирает уже введённое при открытии.
- Мобильная ширина: сетка схлопывается в одну колонку, сводка идёт после карточек.

---

### Task 1: Двухколоночный макет страницы оформления

**Files:**
- Modify: `src/components/shop/checkout-dialog.tsx`

**Interfaces:**
- Consumes: `CartApi` из `use-cart.ts` (`items`, `count`, `subtotal`, `shipperSurcharge`), `FREE_DELIVERY_FROM`, `formatPrice`, `pluralize` из `./utils`.
- Produces: локальные компоненты `CheckoutCard` (card с иконкой/заголовком/действием), `SummaryRow`; page-режим рендерит `<form>`-сетку.

- [ ] **Step 1: Перестроить `content`.** Форма становится сеткой:

```tsx
<form onSubmit={submit} noValidate className="grid items-start gap-6 lg:grid-cols-[1fr_360px]">
  <div className="min-w-0 space-y-4">/* карточки «Корзина», «Получатель и адрес», «Оплата» */</div>
  <aside className="lg:sticky lg:top-24" aria-label="Сводка заказа">/* сводка + submit */</aside>
</form>
```

- [ ] **Step 2: Карточка «Корзина».** Заголовок: иконка `ShoppingCart` в рамке, `Корзина`, справа `<a href="/?cart=1">Изменить</a>`; под ним сумма/количество; список `cart.items` (next/image 80px object-contain, название, `qty × цена`, сумма строки); радиокарточки способа получения «Транспортной компанией» / «Самовывоз».
- [ ] **Step 3: Карточка «Получатель и адрес».** Заголовок с `Home`; сохранённый адрес (select, если есть), имя, телефон, email, адрес (textarea, только при доставке ТК). Ошибки валидации — под полями, как сейчас.
- [ ] **Step 4: Карточка «Оплата».** Заголовок с `CreditCard`; радиокарточки оплаты, комментарий.
- [ ] **Step 5: Сводка справа.** `ReceiptText` + «Сводка заказа»; строки «Товары (N)», надбавка шиппера (если есть), «Доставка» (+`deliveryInfo`), разделитель, «Итого»; выбранный способ оплаты; примечание про условия; submit-кнопка «Подтвердить заказ · сумма»; строка про email, если он указан.
- [ ] **Step 6: Page-режим.** `shop-container` без `max-w-3xl`; h1 «Оформление заказа»; при `order` — центрированная карточка с `SuccessView`.
- [ ] **Step 7: Проверка типов и линтера.** Run: `bun run typecheck`. Run: `bun run lint`. Expected: без ошибок.

### Task 2: Убрать «Курьером» из интерфейса

**Files:**
- Modify: `src/components/shop/checkout-dialog.tsx` (заголовок радиокарточки)
- Modify: `src/components/shop/footer.tsx:12`

**Interfaces:**
- Consumes: ничего нового.
- Produces: подпись «Транспортной компанией»; внутреннее значение `"courier"` не меняется.

- [ ] **Step 1: Checkout.** `title="Курьером"` → `title="Транспортной компанией"`, подзаголовок «2–4 дня» оставить; убедиться, что `setDelivery("courier")` и валидация не тронуты.
- [ ] **Step 2: Footer.** `"Курьером по России 2–4 дня, бесплатно от 3 000 ₽"` → `"Транспортной компанией по России 2–4 дня, бесплатно от 3 000 ₽"`.
- [ ] **Step 3: Проверить, что не осталось.** Run: `rg "Курьер" src`. Expected: пусто.

### Task 3: Полная проверка

**Files:** нет изменений.

- [ ] **Step 1:** Run: `bun run typecheck` → без ошибок.
- [ ] **Step 2:** Run: `bun run lint` → без ошибок.
- [ ] **Step 3:** Run: `bun run test:site` → все тесты зелёные (контракт API не менялся).
- [ ] **Step 4:** Визуальная проверка: `bun run dev` на 3000, открыть `/?checkout=1` (с товаром в корзине и без), сверить с референсом: две колонки, карточки с иконками, сводка справа, кнопка в сводке; мобильная ширина.
