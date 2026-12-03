"use client";

// Отдельная страница категории или коллекции (виртуальные роуты
// /?category=<slug> и /?collection=<slug>): хлебные крошки, шапка с
// названием и счётчиком, тулбар фильтров и сортировки (category-filters.tsx)
// и сетка товаров. Отдельной строки категорий здесь нет: переход между
// категориями — через основное меню шапки или секцию «Категория» в панели
// «Фильтры». Это самостоятельная страница каталога, а не витрина с фильтром:
// без главного баннера, плиток и хитов продаж. Товары загружаются один раз,
// дальше фильтры и сортировка применяются мгновенно на клиенте.
//
// mode="category" — категория каталога (постер, «товаров в категории»);
// mode="collection" — коллекция из админки (без постера категории, ярлык
// «Коллекция», «товаров в коллекции», у каждого товара свой состав);
// mode="line" — товары линейки из полосы брендов (без постера, название —
// само значение линейки из URL).

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { SearchX } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  CategoryFilterBar,
  EMPTY_CATEGORY_FILTERS,
  applyCategoryFilters,
  isCategoryFiltersActive,
  sortCategoryProducts,
  type CategoryFilters,
} from "./category-filters";
import { categoryTileImage } from "./category-images";
import { ProductCard } from "./product-card";
import { pluralize } from "./utils";
import type { CategoryWithCount, CollectionWithCount, Product } from "./types";

interface CategoryPageProps {
  /** Категория каталога, коллекция (подборка) или линейка (полоса брендов) */
  mode?: "category" | "collection" | "line";
  slug: string;
  categories: CategoryWithCount[];
  /** true, когда список категорий загружен (до этого «не найдено» не показываем) */
  categoriesReady: boolean;
  cartEnabled: boolean;
  onQuickAdd: (product: Product) => void;
  onOpenProduct: (product: Product) => void;
  /** Перейти на страницу другой категории */
  onSelectCategory: (slug: string) => void;
  onGoHome: () => void;
  /** «Все товары»: вернуться на витрину, к секции каталога */
  onGoCatalog: () => void;
}

export function CategoryPage({
  mode = "category",
  slug,
  categories,
  categoriesReady,
  cartEnabled,
  onQuickAdd,
  onOpenProduct,
  onSelectCategory,
  onGoHome,
  onGoCatalog,
}: CategoryPageProps) {
  const isCollection = mode === "collection";
  const isLine = mode === "line";

  // Все товары страницы — загружаются один раз; фильтры и сортировка
  // применяются на клиенте мгновенно, без перезагрузки списка
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState("popular");
  const [filters, setFilters] = useState<CategoryFilters>({ ...EMPTY_CATEGORY_FILTERS });

  // Список коллекций — для названия и «не найдено» на странице коллекции
  const [collections, setCollections] = useState<CollectionWithCount[]>([]);
  const [collectionsReady, setCollectionsReady] = useState(!isCollection);

  // Товары страницы; при смене категории/коллекции компонент перемонтируется
  // (key=slug / key=`collection-${slug}`). loading=true ставится только
  // в инициализации (не в effect)
  useEffect(() => {
    const controller = new AbortController();
    const query = isCollection ? "collection" : isLine ? "line" : "category";
    fetch(`/api/products?${query}=${encodeURIComponent(slug)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("bad response"))))
      .then((data: Product[]) => {
        setAllProducts(data);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setLoading(false);
      });
    return () => controller.abort();
  }, [isCollection, isLine, slug]);

  // Список коллекций магазина нужен странице коллекции: название из него,
  // удалённая коллекция — «не найдено»
  useEffect(() => {
    if (!isCollection) return;
    const controller = new AbortController();
    fetch("/api/collections", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("bad response"))))
      .then((data: CollectionWithCount[]) => {
        setCollections(data);
        setCollectionsReady(true);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setCollectionsReady(true);
      });
    return () => controller.abort();
  }, [isCollection]);

  // Отфильтрованный и отсортированный список — единый источник для сетки
  // и счётчика «Показано N из M»
  const visibleProducts = useMemo(
    () => sortCategoryProducts(applyCategoryFilters(allProducts, filters), sort),
    [allProducts, filters, sort],
  );

  const info = isCollection
    ? collections.find((item) => item.slug === slug)
    : categories.find((item) => item.slug === slug);
  // У линейки нет справочника: значение из URL — уже название страницы
  const isNotFound = isLine
    ? false
    : isCollection
      ? collectionsReady && !info
      : categoriesReady && !info;
  const pageName = isLine ? slug : (info?.name ?? (isCollection ? "Коллекция" : "Категория"));
  const inWhat = isCollection ? "в коллекции" : isLine ? "в линейке" : "в категории";

  // Неизвестный слаг — честная страница «не найдено» (когда список точно загружен)
  if (isNotFound) {
    return (
      <div className="shop-container flex flex-col items-center gap-3 py-24 text-center">
        <SearchX className="size-12 text-gray-300" aria-hidden="true" />
        <h1 className="text-lg font-bold text-gray-900">
          {isCollection ? "Коллекция не найдена" : "Категория не найдена"}
        </h1>
        <p className="max-w-xs text-sm text-gray-500">
          {isCollection
            ? "Такой коллекции больше нет — возможно, её удалили из магазина."
            : "Такой категории больше нет — возможно, её удалили из магазина."}
        </p>
        <button
          type="button"
          onClick={onGoHome}
          className="mt-1 rounded-full bg-[#CC0000] px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
        >
          На главную
        </button>
      </div>
    );
  }

  const breadcrumbClass =
    "rounded-sm font-medium transition-colors hover:text-[#CC0000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30";

  return (
    <div className="shop-container pb-2 pt-6 sm:pt-8">
      {/* Хлебные крошки: Главная / Каталог / <Категория или коллекция> */}
      <nav
        aria-label="Хлебные крошки"
        className="flex flex-wrap items-center gap-1.5 text-sm text-gray-500"
      >
        <button type="button" onClick={onGoHome} className={breadcrumbClass}>
          Главная
        </button>
        <span aria-hidden="true">/</span>
        <button type="button" onClick={onGoCatalog} className={breadcrumbClass}>
          Каталог
        </button>
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="font-semibold text-gray-900">
          {pageName}
        </span>
      </nav>

      {/* Шапка страницы: название, счётчик, постер категории (у коллекции постера нет) */}
      <div className="mt-4 flex items-center justify-between gap-5">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <span className="block h-8 w-1.5 shrink-0 rounded-full bg-[#CC0000]" aria-hidden="true" />
            <div className="min-w-0">
              {isCollection && (
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#CC0000]">
                  Коллекция
                </p>
              )}
              <h1 className="truncate text-2xl font-extrabold tracking-tight text-gray-900 sm:text-3xl">
                {pageName}
              </h1>
            </div>
          </div>
          <p className="mt-2 text-sm text-gray-500" aria-live="polite">
            {loading
              ? "Загружаем товары…"
              : isCategoryFiltersActive(filters)
                ? `Показано ${visibleProducts.length} из ${allProducts.length} ${pluralize(allProducts.length, "товара", "товаров", "товаров")}`
                : `${allProducts.length} ${pluralize(allProducts.length, "товар", "товара", "товаров")} ${inWhat}`}
          </p>
        </div>
        {!isCollection && !isLine && (
          <span className="block shrink-0 overflow-hidden rounded-2xl ring-1 ring-gray-200">
            <Image
              src={categoryTileImage(slug)}
              alt={`Категория «${pageName}»`}
              width={144}
              height={144}
              unoptimized
              className="size-20 object-cover sm:size-28 lg:size-32"
            />
          </span>
        )}
      </div>

      {/* Тулбар фильтров и сортировки: панель «Фильтры» (внутри — навигация
          по категориям) доступна всегда, сортировка и группы фильтров —
          когда есть товары */}
      {!loading && (
        <div className="mt-6">
          <CategoryFilterBar
            allProducts={allProducts}
            categories={categories}
            currentCategory={isCollection || isLine ? "" : slug}
            onSelectCategory={onSelectCategory}
            filters={filters}
            onFiltersChange={setFilters}
            sort={sort}
            onSortChange={setSort}
            resultCount={visibleProducts.length}
          />
        </div>
      )}

      {/* Товары страницы */}
      {loading ? (
        <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 10 }, (_, index) => (
            <div key={index} className="space-y-2.5">
              <Skeleton className="aspect-square rounded-xl" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-5 w-1/2" />
            </div>
          ))}
        </div>
      ) : allProducts.length === 0 ? (
        <div className="mt-8 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-gray-300 py-16 text-center">
          <p className="text-base font-bold text-gray-900">
            {isCollection
              ? "В этой коллекции пока пусто"
              : isLine
                ? "В этой линейке пока пусто"
                : "В этой категории пока пусто"}
          </p>
          <p className="max-w-xs text-sm text-gray-500">
            {isCollection
              ? "Товары коллекции назначаются в админ-панели — загляните в соседние категории."
              : isLine
                ? "Товары этой линейки появятся здесь, как только будут добавлены в каталог."
                : "Загляните в соседние категории или вернитесь к полному каталогу."}
          </p>
          <button
            type="button"
            onClick={onGoCatalog}
            className="mt-1 rounded-full bg-[#CC0000] px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
          >
            Все товары
          </button>
        </div>
      ) : visibleProducts.length === 0 ? (
        // Фильтры отсеяли всё: честное «ничего не подошло» со сбросом
        <div className="mt-8 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-gray-300 py-16 text-center">
          <SearchX className="size-12 text-gray-300" aria-hidden="true" />
          <p className="text-base font-bold text-gray-900">Под фильтры ничего не подошло</p>
          <p className="max-w-xs text-sm text-gray-500">
            Здесь есть {allProducts.length}{" "}
            {pluralize(allProducts.length, "товар", "товара", "товаров")} — попробуйте расширить
            цену или убрать часть параметров.
          </p>
          <button
            type="button"
            onClick={() => setFilters({ ...EMPTY_CATEGORY_FILTERS })}
            className="mt-1 rounded-full bg-[#CC0000] px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
          >
            Сбросить фильтры
          </button>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {visibleProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              onOpen={onOpenProduct}
              onAdd={onQuickAdd}
              canAdd={cartEnabled}
            />
          ))}
        </div>
      )}
    </div>
  );
}
