# Шаблон главной страницы — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Редактор «Шаблон» задаёт логический список блоков главной страницы; товарные блоки получают «живые» признаки (Новинка с 30-дневным таймером, Распродажа, Ликвидация).

**Architecture:** Шаблон хранится JSON'ом в `SiteSettings.homeTemplate` (как баннеры/бренды/ленты). Дефолт повторяет текущую главную. Ленты коллекций остаются в «Коллекциях» (единый источник картинок), шаблон ссылается на коллекцию. Новые признаки товара: `newUntil`, `clearance`; «распродажа» вычисляется из `oldPrice > price`.

**Tech Stack:** Next.js App Router, TS strict, Prisma/SQLite, zod, Vitest (site), dnd-kit.

**Spec:** решение в переписке (2026-12-08) + `docs/superpowers/specs/2026-12-07-shipper-originals-design.md` (стиль).

## Global Constraints

- Дефолтный шаблон = текущий порядок главной: ничего не меняется, пока админ не настроил.
- Фиксированные блоки (Меню, Логотипы, Баннер) отображаются в редакторе заблокированными: не перетаскиваются и не удаляются.
- «Новинка» = `badge == "new" && newUntil > now`; ручное включение бейджа сбрасывает таймер на 30 дней.
- «Распродажа» = `oldPrice > price` (включая товары под заказ); «Ликвидация» = `clearance = true`.
- Ленты: уникальное имя, картинка из настроек «Коллекций», порядок на главной задаёт шаблон.
- Тесты: `bun run test:site -- <фильтр>`; каждая задача заканчивается коммитом.

## Review Focus

- Таймер новинки: истечение 30 дней скрывает бейдж без фоновых задач; повторное включение сбрасывает срок.
- Удалённая лента: блок шаблона не рендерится и не роняет главную; редактор предупреждает.
- Пустые блоки (нет товаров) на главной не оставляют пустых дыр.
- Дефолт без сохранённого шаблона совпадает с прежней главной.
- Ликвидация и распродажа одновременно: оба признака независимы.

---

### Task 1: Схема и миграции

**Files:** `prisma/schema.prisma`

- [ ] `Product.newUntil DateTime?`, `Product.clearance Boolean @default(false)`, `SiteSettings.homeTemplate String @default("[]")`.
- [ ] `bunx prisma migrate dev --name home_template_and_product_flags && bun run db:generate`.
- [ ] Commit.

### Task 2: Признаки товара в API

**Files:** `src/app/api/products/_shared.ts`, `src/app/api/internal/catalog/drafts/route.ts`, `src/app/api/products/route.ts`, `src/lib/product-badges.ts` (new), tests.

**Interfaces:**
- Produces: `effectiveBadge(product: { badge: string | null; newUntil: Date | string | null }, now?: number): string | null`.
- API принимает `badge` (`hit|new|sale|deal|null`), `clearance` (boolean); `newUntil`:
  - при `badge = "new"` и отсутствии `newUntil` → `now + 30 дней`;
  - при ручной смене badge на `new` → таймер сбрасывается;
  - при `badge != "new"` → `newUntil = null`.
- Новый товар (POST сайта и импорт-черновик): `badge = "new"`, `newUntil = now + 30 дней`.

- [ ] Тесты `effectiveBadge` (активен/истёк/нет) и API (PUT badge=new сбрасывает newUntil, clearance сохраняется, невалидный badge → 400).
- [ ] Реализация, зелёные прогоны, commit.

### Task 3: Контракт шаблона

**Files:** `src/components/shop/types.ts`, `src/app/api/settings/route.ts`, test `tests/site/settings-template.test.ts`.

**Interfaces:**
```ts
export type HomeBlockType =
  | "categories" | "ribbon" | "hits" | "new" | "sale" | "clearance";
export interface HomeBlock {
  id: string;
  type: HomeBlockType;
  /** Для ribbon: коллекция ленты (настройки и картинка - во вкладке Коллекции) */
  collectionSlug?: string;
}
export const MAX_HOME_BLOCKS = 30;
export function normalizeHomeTemplate(settings): HomeBlock[];
export const DEFAULT_HOME_TEMPLATE: HomeBlock[]; // categories, hits, new, sale
```
- [ ] Тест: PUT валидного шаблона → GET тот же порядок; ribbon без существующей ленты → 400; повтор блока разрешён; неизвестный тип → 400.
- [ ] Реализация по образцу `collectionRibbons` (JSON, лимит, валидация коллекции по `collectionRibbons`), commit.

### Task 4: Ленты коллекций — имя и сортировка

**Files:** `src/components/shop/admin/collection-ribbons-editor.tsx`, `src/app/api/settings/route.ts`.

- [ ] Тип ленты: + `name: string` (уникальное, дефолт = имя коллекции); PUT валидирует уникальность.
- [ ] Убрать drag&drop; сортировка списка: «По алфавиту» / «Новые выше» (по `addedAt` не хранится — новый элемент получает `id` с timestamp; сортировать по порядку массива для «новые выше»: новые добавляются в конец? Решение: хранить `createdAt` ISO в элементе).
- [ ] Тесты API на уникальность имён; commit.

### Task 5: Редактор «Шаблон»

**Files:** `src/components/shop/admin/template-tab.tsx` (new), `admin-panel.tsx`.

- [ ] Вкладка «Шаблон»: заблокированные Меню/Логотипы/Баннер сверху; список блоков с dnd; кнопка «Добавить блок» (select типа); для ribbon — select коллекции из лент; удаление; предупреждение «лента удалена».
- [ ] Сохранение PUT /api/settings; состояния загрузки/ошибок; commit после typecheck/lint.

### Task 6: Главная по шаблону

**Files:** `src/app/page.tsx`, `src/components/shop/collection-ribbon.tsx`, new `src/components/shop/home-blocks.tsx`.

- [ ] `HomeSections`: рендер блоков по `normalizeHomeTemplate(siteSettings)`:
  - categories → `CategoryTiles`;
  - ribbon → `CollectionRibbon` (по `collectionSlug`, скрыт если ленты нет);
  - hits → карусель `featured`;
  - new → товары с эффективным бейджем new;
  - sale → `oldPrice > price`;
  - clearance → `clearance = true && stock > 0`.
- [ ] Пустые товарные блоки не рендерятся; каждый блок заголовок + стрелки (ручная карусель).
- [ ] Данные товаров: запросы через `/api/products` с параметрами (добавить `new=1`, `sale=1`, `clearance=1` фильтры в GET или фильтровать на клиенте из общего списка).
- [ ] Commit.

### Task 7: Документация и финальные прогоны

- [ ] `docs/production-deploy.md`: миграции `home_template_and_product_flags`.
- [ ] `bun run test:site && bun run test:importer && bun run typecheck && bun run lint`.
- [ ] Commit.

## Дополнение (подтверждено 2026-12-08): отдельная страница каталога

- Блок «Каталог всех товаров» убрать с главной полностью.
- В шапке после «Категории» добавить пункт «Каталог» → отдельная страница `?catalog=1`.
- Страница каталога: все опубликованные товары + расширенные фильтры (категория, поиск, сортировка, наличие/под заказ, цена); переиспользовать существующие `CategoryPage`/`category-filters` в новом режиме `mode="catalog"`.
- Все прежние переходы «в каталог» (hero, кнопки «Смотреть каталог», футер) направить на `?catalog=1`.

### Task 8: Каталог отдельной страницей

**Files:** `src/app/page.tsx`, `src/components/shop/header.tsx`, `src/components/shop/category-page.tsx`, `src/components/shop/category-filters.tsx`.

- [ ] Роут `?catalog=1` (приоритет ниже product/category/collection/line), рендер `CategoryPage mode="catalog"` со всеми товарами.
- [ ] Убрать секцию `id="catalog"` с главной; `scrollTo("catalog")`/onShopNow заменить на переход `?catalog=1`.
- [ ] Пункт меню «Каталог» после «Категории» (и в мобильном меню).
- [ ] Расширенные фильтры каталога: цена от/до, «только в наличии», «под заказ», сортировка.
- [ ] Тесты API фильтров (если добавляются параметры в `/api/products`), typecheck/lint, commit.

## Открытые мелочи (решения билдера)

- Порядок блоков по умолчанию: `categories → hits → new → sale`.
- «Новинки», «Хиты» и т.п. показываются каруселью с ручным листанием (без автопрокрутки), как ленты.
