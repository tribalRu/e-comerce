# Частичная оплата и учёт платежей Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Предоплата для заказных кукол, журнал платежей в orders, ручной учёт оплат в админке и инвойсы в ЛК.

**Architecture:** `Product.prepaymentAmount` (сайт) → checkout передаёт предоплату по позициям → orders хранит `prepaymentExpected`, `paidAmount` и журнал `Payment` (инвойс = запись платежа). Админка orders вносит платежи вручную; уведомление покупателю идёт orders → сайт (HMAC) → Telegram/почта, best-effort. ЛК показывает инвойсы из orders.

**Tech Stack:** Next.js, TypeScript strict, Prisma + SQLite (сайт и orders), zod, Vitest, bun.

**Spec:** `docs/superpowers/specs/2026-12-20-partial-payments-design.md`

## Решения

- Предоплата за единицу товара; смешанная корзина: к оплате сейчас = предоплата по предоплатным позициям + полная стоимость остальных + доставка; доставка всегда при получении.
- Доплата запрашивается кнопкой в orders; инвойсы в ЛК без PDF (печать браузером).

## Review Focus

1. Товар без предоплаты → суммы в корзине и заказе не меняются.
2. Повтор checkout с тем же `idempotencyKey` → платежи и предоплата не задваиваются.
3. Платёж больше остатка → бейдж «Полностью оплачено», остаток не отрицательный.
4. Сторно (отрицательный платёж) корректно уменьшает `paidAmount`.
5. Сайт недоступен при записи платежа → платёж сохранён, уведомление пропущено без 500.
6. Инвойсы в ЛК видны только владельцу заказов.

---

### Task 1: Каталог — предоплата товара

**Files:** Modify `prisma/schema.prisma` (Product), `src/components/shop/types.ts`, `src/app/api/products/_shared.ts`, `src/app/api/products/route.ts`, `src/components/shop/admin/product-edit-page.tsx`; Test `tests/site/products-put.test.ts`.

**Interfaces:** Produces `Product.prepaymentAmount: number` (0 | 1000 | 5000), API принимает `prepaymentAmount`.

- [ ] Schema + migration `product_prepayment_amount`.
- [ ] types.ts: поле в `Product` и в форме-пустышке.
- [ ] `_shared.ts`: разбор `prepaymentAmount` (только 0/1000/5000, иначе 400) и сохранение.
- [ ] `products/route.ts`: поле в select/ответе.
- [ ] product-edit-page: селект «Предоплата» (Нет / 1000 / 5000).
- [ ] RED→GREEN тест PUT: 1000 сохраняется, 1234 → 400.
- [ ] typecheck + коммит.

### Task 2: Корзина, checkout, письма

**Files:** Modify `src/app/api/cart/route.ts` (если нужно), компоненты корзины/сводки, `src/components/shop/checkout-dialog.tsx`, `src/app/api/orders/route.ts`, `mini-services/orders/src/app/api/internal/orders/route.ts` (item `prepaymentAmount`, order `prepaymentExpected`), `src/lib/email.ts`, `src/lib/telegram.ts`; Tests `tests/site/orders-shipper.test.ts` и новый `tests/site/order-prepayment.test.ts`.

**Interfaces:** Produces `OrderItem.prepaymentAmount`, `Order.prepaymentExpected`; «К оплате сейчас» в сводке; в письме/Telegram строки «Предоплата» и «К оплате».

- [ ] RED: checkout с предоплатной позицией → в orders уходит `prepaymentAmount`, `prepaymentExpected = 1000 × qty`.
- [ ] Сводка корзины: строки «Предоплата» и «К оплате сейчас», остаток.
- [ ] Письмо/Telegram: разбивка + приписка про остаток и оповещение.
- [ ] GREEN + коммит.

### Task 3: Orders — журнал платежей и админка

**Files:** Modify `mini-services/orders/prisma/schema.prisma`, `src/app/api/admin/orders/[id]/route.ts`, `src/app/page.tsx`, `src/lib/site-client.ts`; Create `src/app/api/admin/orders/[id]/payments/route.ts`, `src/lib/payments.ts`; Test `tests/unit/payments.test.ts`.

**Interfaces:** Produces `Payment` (sequence, amount, kind, comment), `paidAmount` = Σ; admin API `POST /api/admin/orders/[id]/payments`; бейджи; `notifySitePayment(...)`.

- [ ] Schema + migration; `recordPayment(orderId, amount, kind, comment)` в транзакции (sequence = max + 1, paidAmount пересчёт).
- [ ] RED: запись платежа, нумерация инвойсов, сторно, overpay не ломает.
- [ ] Admin API + UI: кнопки «Предоплата N», «Доплата», ручная сумма, список платежей, бейджи.
- [ ] Уведомление сайту о платеже (best-effort) + кнопка «Запросить доплату».
- [ ] GREEN + typecheck + коммит.

### Task 4: ЛК — инвойсы

**Files:** Modify `src/app/api/account/orders/route.ts` (платежи в ответе), `src/components/shop/account-page.tsx`, `src/app/page.tsx` (новый `?account=invoices`); Tests `tests/site/account-invoices.test.ts`.

**Interfaces:** Consumes `GET /api/internal/orders?userId=` (payments внутри).

- [ ] Блок «Инвойс» в деталях заказа и экран «Счета и инвойсы» (по клику - карточка с печатью).
- [ ] RED→GREEN: инвойсы только свои, у чужих пусто.
- [ ] Коммит.

### Task 5: Уведомления об оплате, env, финал

**Files:** Modify `src/app/api/internal/payment-notify/route.ts` (Create), `docs/production-deploy.md`, `.env.example`; Tests `tests/site/payment-notify.test.ts`.

- [ ] `POST /api/internal/payment-notify` (HMAC): `{ userId, orderNumber, amount, paid, total, kind }` → Telegram/почта soft-fail.
- [ ] Docs: порядок деплоя (миграции сайта и orders, пересборка).
- [ ] Финальные прогоны: site typecheck/tests, orders typecheck/tests, lint.
