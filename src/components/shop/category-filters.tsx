"use client";

// Сортировка и фильтры страницы категории — тулбар пилюль в стиле Target:
// «Фильтры / Сортировка / Цена / Бренд / Возраст / Рейтинг / Предложения».
// Каждая пилюля открывает поповер с честными фасетными счётчиками; кнопка
// «Фильтры» — общая панель (шит: снизу на мобильном, справа на десктопе),
// первой секцией в ней — навигация по категориям («Все товары» + соседние
// категории со счётчиками): отдельной строки категорий на странице нет.
// Фильтрация и сортировка мгновенные, на клиенте: страница категории уже
// держит все товары категории в памяти, поэтому счётчики не «плывут»
// при комбинировании фильтров, а интерфейс отвечает без перезагрузки.

import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { Stars } from "./stars";
import { SORT_OPTIONS, clamp, formatPrice, pluralize } from "./utils";
import type { CategoryWithCount, Product } from "./types";

// ---------------------------------------------------------------------------
// Модель фильтров и движок

export interface CategoryFilters {
  /** Выбранные бренды (пусто — любой бренд) */
  brands: string[];
  /** Коллекции (серии/тематики) по slug (пусто — любые); внутри группы ИЛИ:
   *  товар учитывается, если входит хоть в одну из выбранных коллекций */
  collections: string[];
  /** Выбранные минимальные возрасты ageMin (пусто — любой возраст) */
  ages: number[];
  /** Предложения: «discounted» (есть oldPrice) и/или ключи бейджа hit/new/deal */
  offers: string[];
  /** Только товары в наличии (stock > 0) */
  availableOnly: boolean;
  /** Можно заказать при отсутствии на складе */
  orderableOnly: boolean;
  /** Минимальный рейтинг (0 — любой) */
  minRating: number;
  /** Границы цены (null — не ограничивать) */
  priceMin: number | null;
  priceMax: number | null;
}

export const EMPTY_CATEGORY_FILTERS: CategoryFilters = {
  brands: [],
  collections: [],
  ages: [],
  offers: [],
  availableOnly: false,
  orderableOnly: false,
  minRating: 0,
  priceMin: null,
  priceMax: null,
};

export function isCategoryFiltersActive(filters: CategoryFilters): boolean {
  return (
    filters.brands.length > 0 ||
    filters.collections.length > 0 ||
    filters.ages.length > 0 ||
    filters.offers.length > 0 ||
    filters.availableOnly ||
    filters.orderableOnly ||
    filters.minRating > 0 ||
    filters.priceMin != null ||
    filters.priceMax != null
  );
}

/** Отфильтровать товары категории по текущим значениям (внутри группы — ИЛИ) */
export function applyCategoryFilters(
  products: Product[],
  filters: CategoryFilters,
): Product[] {
  return products.filter((product) => {
    if (filters.brands.length > 0 && !filters.brands.includes(product.brand)) return false;
    if (
      filters.collections.length > 0 &&
      // Товар учитывается, если входит хоть в одну из выбранных коллекций
      !(product.collections ?? []).some((collection) =>
        filters.collections.includes(collection.slug),
      )
    ) {
      return false;
    }
    if (filters.ages.length > 0 && !filters.ages.includes(product.ageMin)) return false;
    if (filters.offers.length > 0 && !matchesOffers(product, filters.offers)) return false;
    if (filters.availableOnly && product.stock <= 0) return false;
    if (filters.orderableOnly && !product.orderable) return false;
    if (filters.minRating > 0 && product.rating < filters.minRating) return false;
    if (filters.priceMin != null && product.price < filters.priceMin) return false;
    if (filters.priceMax != null && product.price > filters.priceMax) return false;
    return true;
  });
}

function matchesOffers(product: Product, offers: string[]): boolean {
  return offers.some((offer) =>
    offer === "discounted" ? product.oldPrice != null : product.badge === offer,
  );
}

/** Клиентская реплика SORT_ORDERS из GET /api/products — смена сортировки
 *  не перезагружает список, фильтры и порядок применяются мгновенно */
export function sortCategoryProducts(products: Product[], sort: string): Product[] {
  const copy = [...products];
  copy.sort((a, b) => {
    switch (sort) {
      case "price_asc":
        return a.price - b.price;
      case "price_desc":
        return b.price - a.price;
      case "rating":
        return b.rating - a.rating || b.reviewsCount - a.reviewsCount;
      case "new":
        return createdAtMs(b) - createdAtMs(a) || b.id - a.id;
      default:
        // popular — как в API: по числу отзывов, затем по рейтингу
        return b.reviewsCount - a.reviewsCount || b.rating - a.rating;
    }
  });
  return copy;
}

function createdAtMs(product: Product): number {
  const time = Date.parse(product.createdAt ?? "");
  return Number.isFinite(time) ? time : 0;
}

// ---------------------------------------------------------------------------
// Фасеты: доступные значения и счётчики по всем товарам категории

const OFFER_KEYS = ["discounted", "hit", "new", "deal"] as const;

const OFFER_LABELS: Record<string, string> = {
  discounted: "Со скидкой",
  hit: "Хит продаж",
  new: "Новинка",
  deal: "Выгодная цена",
};

const RATING_OPTIONS = [4.5, 4, 3];

interface Facets {
  total: number;
  brands: { value: string; label: string; count: number }[];
  collections: { value: string; label: string; count: number }[];
  ages: { value: number; label: string; count: number }[];
  offers: { value: string; label: string; count: number }[];
  ratings: { value: number; count: number }[];
  /** Округлённые до сотен границы цен категории */
  priceMin: number;
  priceMax: number;
}

function buildFacets(products: Product[]): Facets {
  const brands = new Map<string, number>();
  const collections = new Map<string, { name: string; count: number }>();
  const ages = new Map<number, number>();
  const offers = new Map<string, number>();
  for (const product of products) {
    brands.set(product.brand, (brands.get(product.brand) ?? 0) + 1);
    // Товар может входить в несколько коллекций — считается в каждой
    for (const collection of product.collections ?? []) {
      collections.set(collection.slug, {
        name: collection.name,
        count: (collections.get(collection.slug)?.count ?? 0) + 1,
      });
    }
    ages.set(product.ageMin, (ages.get(product.ageMin) ?? 0) + 1);
    if (product.oldPrice != null) {
      offers.set("discounted", (offers.get("discounted") ?? 0) + 1);
    }
    if (product.badge) {
      offers.set(product.badge, (offers.get(product.badge) ?? 0) + 1);
    }
  }
  const prices = products.map((product) => product.price);
  return {
    total: products.length,
    brands: [...brands.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ru"))
      .map(([value, count]) => ({ value, label: value, count })),
    collections: [...collections.entries()]
      .sort((a, b) => b[1].count - a[1].count || a[1].name.localeCompare(b[1].name, "ru"))
      .map(([value, item]) => ({ value, label: item.name, count: item.count })),
    ages: [...ages.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([value, count]) => ({ value, label: ageLabel(value), count })),
    offers: OFFER_KEYS.filter((key) => offers.has(key)).map((key) => ({
      value: key,
      label: OFFER_LABELS[key],
      count: offers.get(key) ?? 0,
    })),
    ratings: RATING_OPTIONS.map((value) => ({
      value,
      count: products.filter((product) => product.rating >= value).length,
    })),
    priceMin: prices.length > 0 ? Math.floor(Math.min(...prices) / 100) * 100 : 0,
    priceMax: prices.length > 0 ? Math.ceil(Math.max(...prices) / 100) * 100 : 0,
  };
}

function ageLabel(age: number): string {
  return `${age}+ ${pluralize(age, "год", "года", "лет")}`;
}

function formatRating(value: number): string {
  return value.toLocaleString("ru-RU");
}

// ---------------------------------------------------------------------------
// Тулбар

interface CategoryFilterBarProps {
  /** Все товары категории (неотфильтрованные) — источник фасетных счётчиков */
  allProducts: Product[];
  /** Категории магазина — навигация в панели «Фильтры» */
  categories: CategoryWithCount[];
  /** Слаг открытой категории (отмечается в списке) */
  currentCategory: string;
  /** Переход на страницу категории; «all» — витрина с полным каталогом */
  onSelectCategory: (slug: string) => void;
  filters: CategoryFilters;
  onFiltersChange: (filters: CategoryFilters) => void;
  sort: string;
  onSortChange: (sort: string) => void;
  /** Сколько товаров видно с текущими фильтрами (для кнопки «Показать N») */
  resultCount: number;
}

export function CategoryFilterBar({
  allProducts,
  categories,
  currentCategory,
  onSelectCategory,
  filters,
  onFiltersChange,
  sort,
  onSortChange,
  resultCount,
}: CategoryFilterBarProps) {
  const isMobile = useIsMobile();
  const [sheetOpen, setSheetOpen] = useState(false);
  // Поиск в длинных списках панелей фильтров (бренды, коллекции)
  const [brandQuery, setBrandQuery] = useState("");
  const [collectionQuery, setCollectionQuery] = useState("");
  // Ряд пилюль не переносится: при нехватке ширины появляются стрелки прокрутки
  const filterRowRef = useRef<HTMLDivElement>(null);
  const [canScroll, setCanScroll] = useState({ left: false, right: false });
  useLayoutEffect(() => {
    const element = filterRowRef.current;
    if (!element) return;
    const update = () => {
      setCanScroll((prev) => {
        const next = {
          left: element.scrollLeft > 4,
          right: element.scrollLeft + element.clientWidth < element.scrollWidth - 4,
        };
        return prev.left === next.left && prev.right === next.right ? prev : next;
      });
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      element.removeEventListener("scroll", update);
      observer.disconnect();
    };
  });
  const scrollFilters = (direction: -1 | 1) => {
    const element = filterRowRef.current;
    if (!element) return;
    element.scrollBy({ left: direction * element.clientWidth * 0.8, behavior: "smooth" });
  };
  const facets = useMemo(() => buildFacets(allProducts), [allProducts]);

  // Есть ли товары в категории: сортировка и фасетные группы имеют смысл
  // только с непустым списком, а «Фильтры» (с навигацией по категориям)
  // доступны всегда
  const hasProducts = allProducts.length > 0;
  const totalProducts = categories.reduce((sum, item) => sum + item.count, 0);

  const setFilters = (patch: Partial<CategoryFilters>) =>
    onFiltersChange({ ...filters, ...patch });

  const resetAll = () => onFiltersChange({ ...EMPTY_CATEGORY_FILTERS });

  const toggleBrand = (brand: string) =>
    setFilters({ brands: toggleInList(filters.brands, brand) });
  const toggleCollection = (slug: string) =>
    setFilters({ collections: toggleInList(filters.collections, slug) });
  const toggleAge = (age: number) => setFilters({ ages: toggleInList(filters.ages, age) });
  const toggleOffer = (offer: string) =>
    setFilters({ offers: toggleInList(filters.offers, offer) });

  // Группа имеет смысл, когда выбор реально делит товары категории
  // (вариант покрывает часть, но не весь список)
  const meaningful = (count: number) => count > 0 && count < facets.total;
  const showBrands = facets.brands.some((option) => meaningful(option.count));
  // Коллекция — предустановленный фильтр: показываем, когда хоть одна
  // коллекция реально делит товары (частично покрывает список)
  const showCollections = facets.collections.some((option) => meaningful(option.count));
  const showAges = facets.ages.some((option) => meaningful(option.count));
  const showOffers = facets.offers.some((option) => meaningful(option.count));
  const showRating = facets.ratings.some((option) => meaningful(option.count));
  const showPrice = new Set(allProducts.map((product) => product.price)).size >= 2;
  // Наличие: те же фильтры, что раньше жили отдельными чекбоксами в каталоге
  const inStockCount = allProducts.filter((product) => product.stock > 0).length;
  const orderableCount = allProducts.filter((product) => product.orderable).length;

  // Группа активна — пилюля подсвечивается, показываем число выбранных значений
  const priceActive = filters.priceMin != null || filters.priceMax != null;
  const brandsActive = filters.brands.length > 0;
  const collectionsActive = filters.collections.length > 0;
  const agesActive = filters.ages.length > 0;
  const ratingActive = filters.minRating > 0;
  const offersActive = filters.offers.length > 0;
  const availabilityActive = filters.availableOnly || filters.orderableOnly;

  // Чипы активных фильтров: каждый можно снять точечно
  const chips: { key: string; group: string; label: string; remove: () => void }[] = [];
  for (const brand of filters.brands) {
    chips.push({
      key: `brand:${brand}`,
      group: "Бренд",
      label: brand,
      remove: () => setFilters({ brands: filters.brands.filter((item) => item !== brand) }),
    });
  }
  for (const slug of filters.collections) {
    const option = facets.collections.find((item) => item.value === slug);
    chips.push({
      key: `collection:${slug}`,
      group: "Коллекция",
      label: option?.label ?? slug,
      remove: () =>
        setFilters({ collections: filters.collections.filter((item) => item !== slug) }),
    });
  }
  for (const age of filters.ages) {
    chips.push({
      key: `age:${age}`,
      group: "Возраст",
      label: ageLabel(age),
      remove: () => setFilters({ ages: filters.ages.filter((item) => item !== age) }),
    });
  }
  for (const offer of filters.offers) {
    chips.push({
      key: `offer:${offer}`,
      group: "Предложения",
      label: OFFER_LABELS[offer] ?? offer,
      remove: () => setFilters({ offers: filters.offers.filter((item) => item !== offer) }),
    });
  }
  if (filters.availableOnly) {
    chips.push({
      key: "available",
      group: "Наличие",
      label: "В наличии",
      remove: () => setFilters({ availableOnly: false }),
    });
  }
  if (filters.orderableOnly) {
    chips.push({
      key: "orderable",
      group: "Наличие",
      label: "Под заказ",
      remove: () => setFilters({ orderableOnly: false }),
    });
  }
  if (filters.minRating > 0) {
    chips.push({
      key: "rating",
      group: "Рейтинг",
      label: `Рейтинг от ${formatRating(filters.minRating)}`,
      remove: () => setFilters({ minRating: 0 }),
    });
  }
  if (filters.priceMin != null) {
    chips.push({
      key: "priceMin",
      group: "Цена",
      label: `От ${formatPrice(filters.priceMin)}`,
      remove: () => setFilters({ priceMin: null }),
    });
  }
  if (filters.priceMax != null) {
    chips.push({
      key: "priceMax",
      group: "Цена",
      label: `До ${formatPrice(filters.priceMax)}`,
      remove: () => setFilters({ priceMax: null }),
    });
  }

  // Навигация по категориям — вместо убранной строки чипов: живёт первой
  // секцией в панели «Фильтры». Выбор — это переход (на страницу категории
  // или на витрину для «all»), поэтому радиогруппа, а не чекбоксы-фильтры
  const categorySection = (
    <FilterSection title="Категория" active={false}>
      <RadioGroup value={currentCategory} onValueChange={onSelectCategory} className="gap-0">
        <CategoryRow
          value="all"
          label="Все товары"
          count={totalProducts}
          selected={currentCategory === "all"}
        />
        {categories.map((category) => (
          <CategoryRow
            key={category.slug}
            value={category.slug}
            label={category.name}
            count={category.count}
            selected={category.slug === currentCategory}
          />
        ))}
      </RadioGroup>
    </FilterSection>
  );

  // Секции общие для панели «Фильтры» и панелей отдельных групп
  const priceControl = (
    <PriceRangeControl facets={facets} filters={filters} onFiltersChange={onFiltersChange} />
  );
  const priceSection = showPrice ? (
    <FilterSection title="Цена" active={priceActive} onReset={() => setFilters({ priceMin: null, priceMax: null })}>
      {priceControl}
    </FilterSection>
  ) : null;

  // Строки списков: одни и те же элементы идут в общую панель и в панель группы
  const brandRowsFor = (options: Facets["brands"]) =>
    options.map((option) => (
      <CheckRow
        key={option.value}
        label={option.label}
        count={option.count}
        checked={filters.brands.includes(option.value)}
        onToggle={() => toggleBrand(option.value)}
      />
    ));
  const collectionRowsFor = (options: Facets["collections"]) =>
    options.map((option) => (
      <CheckRow
        key={option.value}
        label={option.label}
        count={option.count}
        checked={filters.collections.includes(option.value)}
        onToggle={() => toggleCollection(option.value)}
      />
    ));
  const ageRows = facets.ages.map((option) => (
    <CheckRow
      key={option.value}
      label={option.label}
      count={option.count}
      checked={filters.ages.includes(option.value)}
      onToggle={() => toggleAge(option.value)}
    />
  ));
  const ratingRows = (
    <RadioGroup
      value={String(filters.minRating)}
      onValueChange={(value) => setFilters({ minRating: Number(value) })}
      className="gap-0"
    >
      <RatingRow value="0" label="Любой" count={facets.total} />
      {facets.ratings
        .filter((option) => option.count > 0)
        .map((option) => (
          <RatingRow
            key={option.value}
            value={String(option.value)}
            label={`от ${formatRating(option.value)}`}
            stars={option.value}
            count={option.count}
          />
        ))}
    </RadioGroup>
  );
  const offerRows = facets.offers.map((option) => (
    <CheckRow
      key={option.value}
      label={option.label}
      count={option.count}
      checked={filters.offers.includes(option.value)}
      onToggle={() => toggleOffer(option.value)}
    />
  ));
  const availabilityRows = (
    <>
      <CheckRow
        label="Только в наличии"
        count={inStockCount}
        checked={filters.availableOnly}
        onToggle={() => setFilters({ availableOnly: !filters.availableOnly })}
      />
      <CheckRow
        label="Под заказ"
        count={orderableCount}
        checked={filters.orderableOnly}
        onToggle={() => setFilters({ orderableOnly: !filters.orderableOnly })}
      />
    </>
  );

  const brandSection = showBrands ? (
    <FilterSection title="Бренд" active={brandsActive} onReset={() => setFilters({ brands: [] })}>
      {brandRowsFor(facets.brands)}
    </FilterSection>
  ) : null;

  // Коллекция: серии/тематики из админки; товар может входить в несколько
  const collectionSection = showCollections ? (
    <FilterSection
      title="Коллекция"
      active={collectionsActive}
      onReset={() => setFilters({ collections: [] })}
    >
      {collectionRowsFor(facets.collections)}
    </FilterSection>
  ) : null;

  const ageSection = showAges ? (
    <FilterSection title="Возраст" active={agesActive} onReset={() => setFilters({ ages: [] })}>
      {ageRows}
    </FilterSection>
  ) : null;

  const ratingSection = showRating ? (
    <FilterSection title="Рейтинг" active={ratingActive} onReset={() => setFilters({ minRating: 0 })}>
      {ratingRows}
    </FilterSection>
  ) : null;

  const offerSection = showOffers ? (
    <FilterSection title="Предложения" active={offersActive} onReset={() => setFilters({ offers: [] })}>
      {offerRows}
    </FilterSection>
  ) : null;

  const availabilitySection = hasProducts ? (
    <FilterSection
      title="Наличие"
      active={availabilityActive}
      onReset={() => setFilters({ availableOnly: false, orderableOnly: false })}
    >
      {availabilityRows}
    </FilterSection>
  ) : null;

  // Отфильтрованные поиском списки для панелей групп
  const brandOptions = facets.brands.filter((option) =>
    option.label.toLowerCase().includes(brandQuery.trim().toLowerCase()),
  );
  const collectionOptions = facets.collections.filter((option) =>
    option.label.toLowerCase().includes(collectionQuery.trim().toLowerCase()),
  );

  return (
    <div role="group" aria-label="Фильтры и сортировка товаров">
      {/* Ряд пилюль: Фильтры / Сортировка / группы фильтров. Без переноса:
          при нехватке ширины появляются стрелки прокрутки */}
      <div className="flex items-center gap-1.5">
        {canScroll.left ? (
          <button
            type="button"
            onClick={() => scrollFilters(-1)}
            aria-label="Прокрутить фильтры влево"
            className={filterArrowClass}
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
        ) : null}
        <div
          ref={filterRowRef}
          className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto no-scrollbar"
        >
        {/* Панель «Фильтры» показываем всегда: внутри — навигация по
            категориям, отдельной строки чипов на странице больше нет */}
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetTrigger asChild>
            <button type="button" className={pillClass(chips.length > 0)}>
              <SlidersHorizontal className="size-4 shrink-0" aria-hidden="true" />
              <span>Фильтры</span>
              {chips.length > 0 && <span className={pillBadgeClass}>{chips.length}</span>}
              <ChevronDown className="size-3.5 shrink-0 text-gray-400" aria-hidden="true" />
            </button>
          </SheetTrigger>
          <SheetContent
            side={isMobile ? "bottom" : "right"}
            className={cn("gap-0 p-0", isMobile ? "max-h-[85vh]" : "sm:max-w-md")}
          >
            <SheetHeader className="border-b border-gray-100">
              <SheetTitle className="text-base font-bold text-gray-900">Фильтры</SheetTitle>
              <SheetDescription className="text-xs">
                Смените категорию или подберите куклу по цене, бренду и другим параметрам
              </SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto px-4">
              {categorySection}
              {priceSection}
              {brandSection}
              {collectionSection}
              {ageSection}
              {ratingSection}
              {offerSection}
              {availabilitySection}
            </div>
            <SheetFooter className="flex-row gap-2 border-t border-gray-100">
              <button
                type="button"
                onClick={resetAll}
                disabled={chips.length === 0}
                className="h-11 flex-1 rounded-full border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-40"
              >
                Сбросить всё
              </button>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="h-11 flex-1 rounded-full bg-[#CC0000] px-4 text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
              >
                {hasProducts
                  ? `Показать ${resultCount} ${pluralize(resultCount, "товар", "товара", "товаров")}`
                  : "Готово"}
              </button>
            </SheetFooter>
          </SheetContent>
        </Sheet>

        {/* Сортировка имеет смысл, только когда в категории есть товары */}
        {hasProducts && <SortSheet sort={sort} onSortChange={onSortChange} />}

        {priceSection && (
          <FilterSheet
            label="Цена"
            title="Цена"
            active={priceActive}
            onClear={() => setFilters({ priceMin: null, priceMax: null })}
          >
            {priceControl}
          </FilterSheet>
        )}
        {brandSection && (
          <FilterSheet
            label="Бренд"
            title="Бренд"
            active={brandsActive}
            badge={filters.brands.length}
            onClear={() => setFilters({ brands: [] })}
            search={
              <Input
                value={brandQuery}
                onChange={(event) => setBrandQuery(event.target.value)}
                placeholder="Поиск брендов"
                aria-label="Поиск брендов"
                className="h-10"
              />
            }
          >
            {brandRowsFor(brandOptions)}
          </FilterSheet>
        )}
        {collectionSection && (
          <FilterSheet
            label="Коллекция"
            title="Коллекция"
            active={collectionsActive}
            badge={filters.collections.length}
            onClear={() => setFilters({ collections: [] })}
            search={
              <Input
                value={collectionQuery}
                onChange={(event) => setCollectionQuery(event.target.value)}
                placeholder="Поиск коллекций"
                aria-label="Поиск коллекций"
                className="h-10"
              />
            }
          >
            {collectionRowsFor(collectionOptions)}
          </FilterSheet>
        )}
        {ageSection && (
          <FilterSheet
            label="Возраст"
            title="Возраст"
            active={agesActive}
            badge={filters.ages.length}
            onClear={() => setFilters({ ages: [] })}
          >
            {ageRows}
          </FilterSheet>
        )}
        {ratingSection && (
          <FilterSheet
            label="Рейтинг"
            title="Рейтинг"
            active={ratingActive}
            onClear={() => setFilters({ minRating: 0 })}
          >
            {ratingRows}
          </FilterSheet>
        )}
        {offerSection && (
          <FilterSheet
            label="Предложения"
            title="Предложения"
            active={offersActive}
            badge={filters.offers.length}
            onClear={() => setFilters({ offers: [] })}
          >
            {offerRows}
          </FilterSheet>
        )}
        {availabilitySection && (
          <FilterSheet
            label="Наличие"
            title="Наличие"
            active={availabilityActive}
            badge={(filters.availableOnly ? 1 : 0) + (filters.orderableOnly ? 1 : 0)}
            onClear={() => setFilters({ availableOnly: false, orderableOnly: false })}
          >
            {availabilityRows}
          </FilterSheet>
        )}
        </div>
        {canScroll.right ? (
          <button
            type="button"
            onClick={() => scrollFilters(1)}
            aria-label="Прокрутить фильтры вправо"
            className={filterArrowClass}
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Активные фильтры — чипы с точечным снятием */}
      {chips.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.remove}
              aria-label={`Убрать фильтр «${chip.group}: ${chip.label}»`}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#FCE8E8] px-3 text-[13px] font-semibold text-[#CC0000] transition-colors hover:bg-[#FAD9D9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
            >
              {chip.label}
              <X className="size-3.5 shrink-0" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={resetAll}
            className="rounded-sm px-1 text-[13px] font-semibold text-[#CC0000] transition-colors hover:text-[#A80000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
          >
            Очистить всё
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Переиспользуемые элементы

/** Пилюля-фильтр: открывает боковую панель группы (как на референсе Target) */
function FilterSheet({
  label,
  title,
  active,
  badge,
  search,
  onClear,
  children,
}: {
  label: string;
  title: string;
  active: boolean;
  badge?: number;
  /** Поле поиска по длинному списку (бренды, коллекции) */
  search?: ReactNode;
  /** Сброс группы кнопкой «Очистить» в футере */
  onClear: () => void;
  children: ReactNode;
}) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button type="button" className={pillClass(active)} aria-label={`Фильтр «${title}»`}>
          <span className="truncate">{label}</span>
          {badge != null && badge > 0 && <span className={pillBadgeClass}>{badge}</span>}
          <ChevronDown className="size-3.5 shrink-0 text-gray-400" aria-hidden="true" />
        </button>
      </SheetTrigger>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        className={cn("flex flex-col gap-0 p-0", isMobile ? "max-h-[85vh]" : "sm:max-w-sm")}
      >
        <SheetHeader className="border-b border-gray-200 px-5 py-4">
          <SheetTitle className="text-left text-lg font-extrabold text-gray-900">{title}</SheetTitle>
        </SheetHeader>
        {search ? <div className="border-b border-gray-100 px-5 py-3">{search}</div> : null}
        <div className="min-h-0 flex-1 overflow-y-auto px-5">{children}</div>
        <SheetFooter className="flex-row gap-3 border-t border-gray-200 p-4">
          <button type="button" onClick={onClear} className={sheetClearClass}>
            Очистить
          </button>
          <button type="button" onClick={() => setOpen(false)} className={sheetApplyClass}>
            Применить
          </button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** Сортировка: панель с радиосписком и черновиком до «Применить» */
function SortSheet({
  sort,
  onSortChange,
}: {
  sort: string;
  onSortChange: (sort: string) => void;
}) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(sort);
  const sortLabel = SORT_OPTIONS.find((option) => option.value === sort)?.label ?? "Популярные";
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setDraft(sort);
      }}
    >
      <SheetTrigger asChild>
        <button type="button" className={pillClass(sort !== "popular")} aria-label="Сортировка товаров">
          <ArrowUpDown className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">Сортировка: {sortLabel}</span>
          <ChevronDown className="size-3.5 shrink-0 text-gray-400" aria-hidden="true" />
        </button>
      </SheetTrigger>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        className={cn("flex flex-col gap-0 p-0", isMobile ? "max-h-[85vh]" : "sm:max-w-sm")}
      >
        <SheetHeader className="border-b border-gray-200 px-5 py-4">
          <SheetTitle className="text-left text-lg font-extrabold text-gray-900">
            Сортировка
          </SheetTitle>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5">
          <RadioGroup value={draft} onValueChange={setDraft} className="gap-0">
            {SORT_OPTIONS.map((option) => (
              <label
                key={option.value}
                className="flex cursor-pointer select-none items-center gap-3 border-b border-gray-100 py-3.5 last:border-b-0"
              >
                <RadioGroupItem value={option.value} aria-label={option.label} />
                <span className="text-sm text-gray-900">{option.label}</span>
              </label>
            ))}
          </RadioGroup>
        </div>
        <SheetFooter className="flex-row gap-3 border-t border-gray-200 p-4">
          <button type="button" onClick={() => setOpen(false)} className={sheetClearClass}>
            Отмена
          </button>
          <button
            type="button"
            onClick={() => {
              onSortChange(draft);
              setOpen(false);
            }}
            className={sheetApplyClass}
          >
            Применить
          </button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** Секция группы фильтра: заголовок + «Сбросить», когда есть выбор */
function FilterSection({
  title,
  active,
  onReset,
  children,
}: {
  title: string;
  active: boolean;
  /** Сброс группы; у навигационных секций («Категория») сброса нет */
  onReset?: () => void;
  children: ReactNode;
}) {
  return (
    <section className="py-3 first:pt-2 last:pb-1.5">
      <div className="flex items-center justify-between gap-2 px-2">
        <h3 className="text-[13px] font-bold uppercase tracking-wide text-gray-500">{title}</h3>
        {active && (
          <button
            type="button"
            onClick={onReset}
            className="rounded-sm text-xs font-semibold text-[#CC0000] transition-colors hover:text-[#A80000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
          >
            Сбросить
          </button>
        )}
      </div>
      <div className="mt-1.5">{children}</div>
    </section>
  );
}

/** Строка-переключатель списка: чекбокс, название, счётчик */
function CheckRow({
  label,
  count,
  checked,
  onToggle,
}: {
  label: string;
  count: number;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <label className="flex cursor-pointer select-none items-center gap-3 border-b border-gray-100 py-3 transition-colors last:border-b-0 hover:bg-gray-50">
      <Checkbox checked={checked} onCheckedChange={() => onToggle()} aria-label={label} />
      <span className="min-w-0 flex-1 truncate text-sm text-gray-900">{label}</span>
      <span className="shrink-0 text-xs tabular-nums text-gray-400">{count}</span>
    </label>
  );
}

/** Строка выбора рейтинга: радиокнопка, звёзды, счётчик */
function RatingRow({
  value,
  label,
  stars,
  count,
}: {
  value: string;
  label: string;
  stars?: number;
  count: number;
}) {
  return (
    <label className="flex cursor-pointer select-none items-center gap-3 border-b border-gray-100 py-3 transition-colors last:border-b-0 hover:bg-gray-50">
      <RadioGroupItem value={value} aria-label={stars != null ? `Рейтинг ${label}` : "Любой рейтинг"} />
      {stars != null && <Stars rating={stars} />}
      <span className="min-w-0 flex-1 truncate text-sm text-gray-900">{label}</span>
      <span className="shrink-0 text-xs tabular-nums text-gray-400">{count}</span>
    </label>
  );
}

/** Строка выбора категории: радиокнопка, название, счётчик. Выбор — это
 *  переход на страницу категории («all» — витрина с полным каталогом) */
function CategoryRow({
  value,
  label,
  count,
  selected,
}: {
  value: string;
  label: string;
  count: number;
  selected: boolean;
}) {
  return (
    <label className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-gray-50">
      <RadioGroupItem value={value} aria-label={label} />
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-sm",
          selected ? "font-semibold text-gray-900" : "text-gray-800",
        )}
      >
        {label}
      </span>
      <span className="shrink-0 text-xs tabular-nums text-gray-400">{count}</span>
    </label>
  );
}

/** Диапазон цены: ползунок и поля «от/до» с живой фильтрацией */
function PriceRangeControl({
  facets,
  filters,
  onFiltersChange,
}: {
  facets: Facets;
  filters: CategoryFilters;
  onFiltersChange: (filters: CategoryFilters) => void;
}) {
  const from = filters.priceMin ?? facets.priceMin;
  const to = filters.priceMax ?? facets.priceMax;

  // Черновики полей ввода: null — показывать значение из фильтра.
  // Коммит по blur/Enter, чтобы набор числа не дёргал фильтр на каждой цифре
  const [fromDraft, setFromDraft] = useState<string | null>(null);
  const [toDraft, setToDraft] = useState<string | null>(null);
  const shownFrom = fromDraft ?? (filters.priceMin != null ? filters.priceMin.toLocaleString("ru-RU") : "");
  const shownTo = toDraft ?? (filters.priceMax != null ? filters.priceMax.toLocaleString("ru-RU") : "");

  const commit = () => {
    const rawFrom = fromDraft != null ? fromDraft : String(filters.priceMin ?? "");
    const rawTo = toDraft != null ? toDraft : String(filters.priceMax ?? "");
    let nextFrom = parsePriceText(rawFrom, facets);
    let nextTo = parsePriceText(rawTo, facets);
    if (nextFrom != null && nextTo != null && nextFrom > nextTo) {
      [nextFrom, nextTo] = [nextTo, nextFrom];
    }
    onFiltersChange({
      ...filters,
      priceMin: nextFrom === facets.priceMin ? null : nextFrom,
      priceMax: nextTo === facets.priceMax ? null : nextTo,
    });
    setFromDraft(null);
    setToDraft(null);
  };

  return (
    <div className="px-2">
      <div className="flex items-center gap-2.5">
        <Input
          aria-label="Цена от"
          inputMode="numeric"
          placeholder={facets.priceMin.toLocaleString("ru-RU")}
          value={shownFrom}
          onChange={(event) => setFromDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          className="h-9 text-sm"
        />
        <span className="shrink-0 text-sm text-gray-400" aria-hidden="true">
          —
        </span>
        <Input
          aria-label="Цена до"
          inputMode="numeric"
          placeholder={facets.priceMax.toLocaleString("ru-RU")}
          value={shownTo}
          onChange={(event) => setToDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          className="h-9 text-sm"
        />
      </div>
      <Slider
        aria-label="Диапазон цены"
        className="mt-4"
        min={facets.priceMin}
        max={facets.priceMax}
        step={100}
        value={[from, to]}
        onValueChange={(values) => {
          const [nextFrom, nextTo] = values;
          onFiltersChange({
            ...filters,
            priceMin: nextFrom === facets.priceMin ? null : nextFrom,
            priceMax: nextTo === facets.priceMax ? null : nextTo,
          });
        }}
      />
      <p className="mt-2.5 text-xs text-gray-400" aria-live="polite">
        В этой категории: от {formatPrice(facets.priceMin)} до {formatPrice(facets.priceMax)}
      </p>
    </div>
  );
}

/** Разобрать текст поля цены: только цифры, с ограничением по границам */
function parsePriceText(text: string, facets: Facets): number | null {
  const digits = text.replace(/\D/g, "");
  if (!digits) return null;
  return clamp(Number.parseInt(digits, 10), facets.priceMin, facets.priceMax);
}

function toggleInList<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function pillClass(active: boolean) {
  return cn(
    "inline-flex h-10 max-w-full shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30",
    active
      ? "border-[#CC0000]/25 bg-[#FCE8E8] text-[#CC0000]"
      : "border-gray-200 bg-white text-gray-800 hover:border-gray-300 hover:bg-gray-50",
  );
}

const pillBadgeClass =
  "inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#CC0000] px-1 text-[11px] font-bold leading-none text-white tabular-nums";

// Кнопки футера панелей фильтров: серая слева, красная справа (как в референсе)
const sheetClearClass =
  "h-11 flex-1 rounded-full bg-gray-200 text-sm font-semibold text-gray-900 transition-colors hover:bg-gray-300";

const sheetApplyClass =
  "h-11 flex-1 rounded-full bg-[#CC0000] text-sm font-bold text-white transition-colors hover:bg-[#A80000]";

// Стрелки прокрутки ряда пилюль (появляются, когда ряд не влезает)
const filterArrowClass =
  "flex size-8 shrink-0 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-700 transition-colors hover:border-gray-300 hover:bg-gray-50";
