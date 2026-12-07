# Шиппер и оригиналы данных товара — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Оригинальные EN-данные товара для учёта, признак транспортной коробки (шиппера) и выбор «с шиппером» при заказе с надбавкой.

**Architecture:** Аддитивные поля в существующих моделях Prisma сайта; importer заполняет оригиналы при создании черновика через подписанный внутренний API; корзина и заказ считают надбавку на сервере из `SiteSettings.shipperSurcharge`. UI ЛК не входит.

**Tech Stack:** Next.js App Router, TypeScript strict, Prisma + SQLite, zod, Vitest (проекты site и importer).

**Spec:** `docs/superpowers/specs/2026-12-07-shipper-originals-design.md`

## Global Constraints

- TypeScript strict; все внешние данные валидируются zod.
- Миграции: `bunx prisma migrate dev --name <name>` (dev) и `bunx prisma migrate deploy` на сервере; клиент — `bun run db:generate`.
- Надбавка всегда считается сервером из настроек; клиентская цена не принимается.
- Оригиналы не показываются на витрине.
- Тесты: `bun run test:site -- <фильтр>` (корень), `bun run test:importer -- <фильтр>` (корень) или `bun run test:unit -- <фильтр>` в `mini-services/importer`.
- Каждая задача заканчивается коммитом.

## Review Focus

- Надбавка при `quantity > 1`: ожидается надбавка за каждую единицу, сумма = (цена + надбавка) × количество.
- Снятый админом `shipperAvailable` при `withShipper=true` в корзине: заказ проходит без надбавки, без 400.
- `withShipper=true` для товара без шиппера через API: 400, не молчаливое списание.
- Надбавка 0 (настройка не задана): корзина и заказ работают, суммы не ломаются.
- Повторный импорт (refresh) не перезаписывает оригиналы, отредактированные админом.

---

### Task 1: Схема сайта и миграция

**Files:**
- Modify: `prisma/schema.prisma` (Product, CartItem, OrderItem, SiteSettings)

**Interfaces:**
- Produces: `Product.shipperAvailable: Boolean`, `Product.lineOriginal: String?`, `Product.characterOriginal: String?`, `CartItem.withShipper: Boolean`, `OrderItem.withShipper: Boolean`, `OrderItem.shipperFee: Int`, `SiteSettings.shipperSurcharge: Int`.

- [ ] **Step 1: Добавить поля в схему**

```prisma
// Product:
shipperAvailable  Boolean @default(false) // есть транспортная коробка
lineOriginal      String? // линейка EN (учёт)
characterOriginal String? // персонаж EN (учёт)

// CartItem:
withShipper Boolean @default(false)

// OrderItem:
withShipper Boolean @default(false)
shipperFee  Int     @default(0) // надбавка за шиппер, ₽ за единицу (снапшот)

// SiteSettings:
shipperSurcharge Int @default(0) // надбавка за шиппер, ₽
```

- [ ] **Step 2: Миграция и клиент**

Run: `bunx prisma migrate dev --name shipper_and_originals && bun run db:generate`
Expected: миграция создана, клиент сгенерирован, ошибок нет.

- [ ] **Step 3: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): шиппер и оригиналы данных товара"
```

---

### Task 2: API товара принимает оригиналы и шиппер

**Files:**
- Modify: `src/app/api/products/_shared.ts` (`ProductInputData`, `parseProductInput`)
- Test: `tests/site/products-shipper.test.ts` (new)

**Interfaces:**
- Consumes: поля из Task 1.
- Produces: `ProductInputData.lineOriginal?: string | null`, `characterOriginal?: string | null`, `shipperAvailable?: boolean`.

- [ ] **Step 1: Failing test**

```ts
// tests/site/products-shipper.test.ts
it("PUT сохраняет оригиналы и признак шиппера", async () => {
  // создать черновик через POST /api/products, затем PUT:
  // { lineOriginal: "Signature", characterOriginal: "Barbie", shipperAvailable: true }
  // ожидания: 200, в теле товара lineOriginal === "Signature",
  // characterOriginal === "Barbie", shipperAvailable === true
});
it("shipperAvailable не boolean → 400", ...);
it("lineOriginal длиннее 80 символов → 400", ...);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun run test:site -- products-shipper`
Expected: FAIL (поля игнорируются/не сохраняются).

- [ ] **Step 3: Реализовать в `parseProductInput`**

По образцу `brandOriginal` (trim, `""` → `null`, лимит 80). Для `shipperAvailable`: `typeof raw.shipperAvailable !== "boolean"` → ошибка «Признак шиппера должен быть true или false».

- [ ] **Step 4: Run test to verify it passes**

Run: `bun run test:site -- products-shipper`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(products): API принимает оригиналы и признак шиппера"
```

---

### Task 3: Импорт заполняет оригиналы

**Files:**
- Modify: `src/app/api/internal/catalog/drafts/route.ts` (поля черновика)
- Modify: `mini-services/importer/src/lib/siteApi.ts` (тип `DraftInput`)
- Modify: `mini-services/importer/src/worker/processor.ts` (извлечение EN-значений до перевода)
- Modify: `mini-services/importer/src/lib/item-details.ts` (поле `originalName`)
- Test: `mini-services/importer/tests/unit/original-specs.test.ts` (new)

**Interfaces:**
- Consumes: `NormalizedItem.specs` (EN), `scraped.brand`.
- Produces: `draft` payload `lineOriginal?: string`, `characterOriginal?: string`; `ItemDetails.originalName?: string`.
- Функция: `export function pickOriginalSpecs(specs: Record<string, unknown> | undefined): { lineOriginal?: string; characterOriginal?: string }` в `processor.ts` (или рядом).

- [ ] **Step 1: Failing test**

```ts
it("берёт EN-значения линейки и персонажа из сырых характеристик", () => {
  expect(pickOriginalSpecs({ productLine: "Signature", character: "Barbie" }))
    .toEqual({ lineOriginal: "Signature", characterOriginal: "Barbie" });
});
it("пустые и нестроковые значения отбрасываются", () => {
  expect(pickOriginalSpecs({ productLine: "  ", character: 42 })).toEqual({});
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun run test:importer -- original-specs`
Expected: FAIL (`pickOriginalSpecs is not a function`).

- [ ] **Step 3: Реализовать**

- `pickOriginalSpecs`: строки только, trim, непустые, лимит 80.
- В `processItem` передать `...pickOriginalSpecs(scraped.specs)` и `originalName: scraped.name` в details.
- `drafts/route.ts`: принять `lineOriginal`/`characterOriginal` (та же валидация, что `brandOriginal`) и записать в `Product` при создании.
- Refresh (`scrape-data`) оригиналы **не** обновляет.

- [ ] **Step 4: Run tests**

Run: `bun run test:importer -- original-specs && bun run test:importer`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(importer): оригиналы линейки и персонажа из EN-данных"
```

---

### Task 4: Корзина — выбор шиппера и надбавка

**Files:**
- Modify: `src/app/api/cart/_state.ts` (`getCartState`)
- Modify: `src/app/api/cart/[itemId]/route.ts` (PATCH принимает `withShipper`)
- Test: `tests/site/cart-shipper.test.ts` (new)

**Interfaces:**
- Produces: элемент корзины `{ id, quantity, withShipper, product }`; ответ `getCartState` добавляет `shipperSurcharge: number`; `subtotal` = Σ (price + (withShipper ? surcharge : 0)) × quantity.

- [ ] **Step 1: Failing tests**

```ts
it("PATCH withShipper=true для товара с шиппером → надбавка в subtotal", ...);
it("PATCH withShipper=true для товара без шиппера → 400", ...);
it("quantity=2 с шиппером → надбавка × 2", ...);
it("настройка надбавки 0 → subtotal без изменений", ...);
```

- [ ] **Step 2: Run to fail**: `bun run test:site -- cart-shipper` → FAIL.

- [ ] **Step 3: Реализовать**

- `_state.ts`: читать `shipperSurcharge` (`db.siteSettings.findUnique({ where: { id: 1 }, select: { shipperSurcharge: true } })`, дефолт 0); нормализовать `withShipper && product.shipperAvailable` в ответе.
- `[itemId]/route.ts`: в PATCH принять `withShipper?: boolean`; `true` без `product.shipperAvailable` → 400 «У товара нет шиппера».

- [ ] **Step 4: Pass**: `bun run test:site -- cart-shipper` → PASS.

- [ ] **Step 5: Commit**: `git commit -m "feat(cart): выбор шиппера и надбавка к позиции"`.

---

### Task 5: Заказ фиксирует шиппер

**Files:**
- Modify: `src/app/api/orders/route.ts`
- Test: `tests/site/orders-shipper.test.ts` (new)

**Interfaces:**
- Consumes: `withShipper`, `shipperSurcharge` из Task 4.
- Produces: `OrderItem.withShipper/shipperFee` (за единицу), `Order.total` с надбавкой; ответ `POST /api/orders` содержит `order.items: [{ productId, withShipper, shipperFee }]`.

- [ ] **Step 1: Failing tests**

```ts
it("заказ с шиппером: shipperFee = надбавка, total включает её", ...);
it("снятый с товара шиппер не мешает заказу: withShipper=false, fee=0", ...);
```

- [ ] **Step 2: Run to fail**: `bun run test:site -- orders-shipper` → FAIL.

- [ ] **Step 3: Реализовать**

В расчёте `subtotal` и снапшоте `items.create` учитывать `item.withShipper && item.product.shipperAvailable`; `shipperFee` = надбавка или 0. `Order.total = subtotal`.

- [ ] **Step 4: Pass**: `bun run test:site -- orders-shipper` → PASS.

- [ ] **Step 5: Commit**: `git commit -m "feat(orders): шиппер фиксируется в позиции заказа"`.

---

### Task 6: Настройка надбавки

**Files:**
- Modify: `src/app/api/settings/route.ts` (GET/PUT/legacy raw SQL пути)
- Modify: `src/components/shop/admin/settings-tab.tsx` (поле «Надбавка за шиппер, ₽»)
- Test: `tests/site/settings-shipper.test.ts` (new)

**Interfaces:**
- Produces: `shipperSurcharge: number` в ответе настроек; PUT принимает целое 0..100000.

- [ ] **Step 1: Failing test**: `it("PUT shipperSurcharge=1500 → GET возвращает 1500")`, `it("дробное значение → 400")`.
- [ ] **Step 2: Run to fail**: `bun run test:site -- settings-shipper` → FAIL.
- [ ] **Step 3: Реализовать** (в т.ч. ветку `$executeRaw` для dev-сервера без модели, как остальные поля).
- [ ] **Step 4: Pass**: `bun run test:site -- settings-shipper` → PASS.
- [ ] **Step 5: Commit**: `git commit -m "feat(settings): надбавка за шиппер"`.

---

### Task 7: Админка — карточка товара и корзина

**Files:**
- Modify: `src/components/shop/admin/product-edit-page.tsx` (секция «Оригинальные данные (учёт)»: название, бренд, линейка, персонаж; Switch «Шиппер»)
- Modify: `src/components/shop/admin/imports-tab.tsx` (в деталях элемента — `originalName`, только чтение)
- Modify: `src/components/shop/cart-drawer.tsx` (переключатель «С шиппером (+N ₽/шт)» у позиций с шиппером)
- Modify: `src/components/shop/checkout-dialog.tsx` (строка надбавки в итогах)
- Modify: `src/components/shop/types.ts` (`Product.shipperAvailable/lineOriginal/characterOriginal`, типы корзины)

**Interfaces:**
- Consumes: API из Tasks 2, 4, 5, 6.

- [ ] **Step 1: Типы** (`types.ts`) и проброс полей формы/сохранения.
- [ ] **Step 2: Карточка товара**: секция оригиналов + Switch шиппера (сохраняется через существующий PUT).
- [ ] **Step 3: Вкладка импорта**: `originalName` из details в раскрытом элементе.
- [ ] **Step 4: Корзина/чекаут**: переключатель и надбавка в итогах.
- [ ] **Step 5: Проверка**: `bun run typecheck && bun run lint && bun run test:site` → всё зелёное.
- [ ] **Step 6: Commit**: `git commit -m "feat(admin): оригиналы, шиппер и надбавка в интерфейсе"`.

---

### Task 8: Документация и деплой

**Files:**
- Modify: `docs/production-deploy.md` (миграции сайта; новые env не нужны)

- [ ] **Step 1**: Добавить в чек-лист деплоя `bunx prisma migrate deploy` (обе БД) и проверку: `shipperSurcharge` задаётся в админке → «Настройки».
- [ ] **Step 2**: `bun run test:site && bun run test:importer` → всё зелёное.
- [ ] **Step 3: Commit**: `git commit -m "docs(deploy): миграции шиппера"`.
