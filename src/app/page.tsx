"use client";

// КуклаМаркет — единый пользовательский роут `/` (ограничение песочницы):
// без параметров — витрина (hero → категории → хиты → каталог → футер),
// с ?product=<id> — страница товара, с ?category=<slug> — отдельная
// страница категории (хлебные крошки, шапка категории, её товары),
// с ?collection=<slug> — страница коллекции, с ?line=<значение> —
// товары линейки (клик по бренду в полосе под меню).
// Виртуальные переходы меняют URL, работают «Назад»/«Вперёд» браузера —
// ощущение настоящих страниц сайта.

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SearchX, Mic, X } from "lucide-react";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@/components/ui/carousel";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

import { AddedToCartDrawer } from "@/components/shop/added-to-cart";
import { AdminGate } from "@/components/shop/admin/admin-gate";
import { CartDrawer } from "@/components/shop/cart-drawer";
import {
  CategoryFilterBar,
  EMPTY_CATEGORY_FILTERS,
  applyCategoryFilters,
  sortCategoryProducts,
} from "@/components/shop/category-filters";
import { CategoryPage } from "@/components/shop/category-page";
import { CategoryTiles } from "@/components/shop/category-tiles";
import { CheckoutDialog } from "@/components/shop/checkout-dialog";
import { Footer } from "@/components/shop/footer";
import { Header } from "@/components/shop/header";
import { Hero } from "@/components/shop/hero";
import { HomeBlocks } from "@/components/shop/home-blocks";
import { CollectionRibbon } from "@/components/shop/collection-ribbon";
import { CartPage } from "@/components/shop/cart-page";
import { AccountPage } from "@/components/shop/account-page";
import { FavoritesPage } from "@/components/shop/favorites-page";
import { ResetPasswordCard } from "@/components/shop/reset-password-card";
import { ProductCard } from "@/components/shop/product-card";
import { ProductPage } from "@/components/shop/product-page";
import { SectionHeader } from "@/components/shop/section-header";
import { useCart } from "@/components/shop/use-cart";
import { pluralize } from "@/components/shop/utils";
import { brandBarHref, DEFAULT_SITE_FEATURES, normalizeBrandBar, normalizeCollectionRibbons, normalizeHeroBanners, normalizeHomeTemplate } from "@/components/shop/types";
import type {
  BrandBarItem,
  CategoryWithCount,
  HeroBanner,
  Product,
  SiteSettings,
} from "@/components/shop/types";

export default function HomePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-white" aria-hidden="true" />}>
      <Storefront />
    </Suspense>
  );
}

function Storefront() {
  const { toast } = useToast();
  const cart = useCart();
  const router = useRouter();
  const searchParams = useSearchParams();

  // Виртуальные роуты на единственном URL `/`:
  //   /?admin=1            — админ-панель управления магазином (CMS + функционал)
  //   /?admin=1&edit=new   — отдельная страница создания товара (CMS)
  //   /?admin=1&edit=<id>  — отдельная страница редактирования товара (CMS)
  //   /?product=<id>       — страница товара (приоритетнее категории)
  //   /?category=<slug>    — отдельная страница категории каталога
  //   /?collection=<slug>  — страница коллекции (подборки товаров)
  const isAdmin = searchParams.get("admin") === "1";
  const adminEdit = isAdmin ? parseAdminEdit(searchParams.get("edit")) : null;
  const routeProductId = isAdmin ? null : parseProductId(searchParams.get("product"));
  const routeCategory =
    isAdmin || routeProductId != null ? null : parseCategorySlug(searchParams.get("category"));
  // Коллекция из баннера/ссылки: приоритет product > category > collection
  const routeCollection =
    isAdmin || routeProductId != null || routeCategory != null
      ? null
      : parseCollectionSlug(searchParams.get("collection"));
  // Линейка из полосы брендов: минимальный приоритет после коллекции
  const routeLine =
    isAdmin || routeProductId != null || routeCategory != null || routeCollection != null
      ? null
      : parseLineParam(searchParams.get("line"));

  // Отдельная страница каталога (?catalog=1): все товары с фильтрами
  const routeCatalog =
    !isAdmin &&
    routeProductId == null &&
    routeCategory == null &&
    routeCollection == null &&
    routeLine == null &&
    searchParams.get("catalog") === "1";

  // Полная страница корзины (?cart=1)
  const routeCart =
    !isAdmin &&
    routeProductId == null &&
    routeCategory == null &&
    routeCollection == null &&
    routeLine == null &&
    !routeCatalog &&
    searchParams.get("cart") === "1";

  // Страница оформления заказа (?checkout=1): форма вместо узкой модалки
  const routeCheckout =
    !isAdmin &&
    routeProductId == null &&
    routeCategory == null &&
    routeCollection == null &&
    routeLine == null &&
    !routeCatalog &&
    searchParams.get("checkout") === "1";

  // Личный кабинет покупателя (?account=1)
  // Ссылка из письма: ?reset=1&token=...
  const resetToken = searchParams.get("reset") === "1" ? searchParams.get("token") : null;

  const routeAccount =
    !isAdmin &&
    routeProductId == null &&
    routeCategory == null &&
    routeCollection == null &&
    routeLine == null &&
    !routeCatalog &&
    ["1", "settings", "addresses", "about", "address-form", "reviews", "review", "orders", "order", "invoices", "invoice"].includes(
      searchParams.get("account") ?? "",
    );

  // Страница «Избранное» (?favorites=1)
  const routeFavorites =
    !isAdmin &&
    routeProductId == null &&
    routeCategory == null &&
    routeCollection == null &&
    routeLine == null &&
    !routeCatalog &&
    searchParams.get("favorites") === "1";

  const [categories, setCategories] = useState<CategoryWithCount[]>([]);
  // Список категорий загружен (странице категории нужно для «не найдено»)
  const [categoriesReady, setCategoriesReady] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [featured, setFeatured] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  // Откуда пришёл активный поиск: голосовой помечается в /api/products (voice=1),
  // чтобы по логам пополнять словарь хотвордов
  const [searchSource, setSearchSource] = useState<"manual" | "voice">("manual");
  // Запуск голосовой записи из пустого каталога («Повторить голосом»)
  const voiceRetryRef = useRef<(() => void) | null>(null);
  const [sort, setSort] = useState("popular");
  // Фильтры каталога: та же модель и панель, что на страницах категорий
  const [catalogFilters, setCatalogFilters] = useState(EMPTY_CATEGORY_FILTERS);
  const [cartOpen, setCartOpen] = useState(false);
  const [addedProduct, setAddedProduct] = useState<Product | null>(null);
  const [addedQuantity, setAddedQuantity] = useState(1);
  const [addedOpen, setAddedOpen] = useState(false);
  // Секция, к которой нужно проскроллиться после возврата из карточки товара
  const [pendingSection, setPendingSection] = useState<string | null>(null);

  // Настройки сайта из админки: функционал (корзина, ИИ, кабинет, голосовой
  // поиск) + баннеры главной страницы. Пока не загрузились — дефолты (всё включено)
  const [siteSettings, setSiteSettings] = useState<SiteSettings | null>(null);

  // Данные витрины (категории, хиты) — не запрашиваем в режиме админки;
  // после возврата из неё (isAdmin стал false) — перечитываем: там могли
  // изменить товары или хиты продаж
  useEffect(() => {
    if (isAdmin) return;
    fetch("/api/categories")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: CategoryWithCount[]) => {
        setCategories(data);
        setCategoriesReady(true);
      })
      .catch(() => {});
    fetch("/api/products?featured=1&sort=popular")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: Product[]) => setFeatured(data))
      .catch(() => {});
  }, [isAdmin]);

  // Настройки сайта: при первом входе и после каждого возврата из админ-панели
  // (там могли выключить корзину/ИИ или поменять баннер)
  useEffect(() => {
    if (isAdmin) return;
    fetch("/api/settings")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: SiteSettings) => setSiteSettings(data))
      .catch(() => {});
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      const params = new URLSearchParams();
      if (category !== "all") params.set("category", category);
      if (search) {
        params.set("search", search);
        if (searchSource === "voice") params.set("voice", "1");
      }
      fetch(`/api/products?${params.toString()}`, { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error("bad response"))))
        .then((data: Product[]) => {
          setProducts(data);
          setLoading(false);
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setLoading(false);
        });
    }, 150);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [category, search, searchSource, isAdmin]);

  const scrollTo = useCallback((id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // Возврат в каталог: проскроллиться к секции (поиск/категория/акции) после рендера
  useEffect(() => {
    if (
      routeProductId == null &&
      routeCategory == null &&
      routeCollection == null &&
      routeLine == null &&
      pendingSection
    ) {
      const sectionId = pendingSection;
      const timer = setTimeout(() => {
        setPendingSection(null);
        scrollTo(sectionId);
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [routeProductId, routeCategory, routeCollection, routeLine, pendingSection, scrollTo]);

  // Перейти к секции каталога; если открыта карточка товара, страница категории
  // или коллекции — сначала вернуться на витрину
  const goCatalog = useCallback(
    (section: string) => {
      // Линия бренда (?line=) тоже отдельная страница: без неё в условии
      // клик по «Каталогу» на линии лишь скроллил текущую страницу.
      if (
        routeProductId != null ||
        routeCategory != null ||
        routeCollection != null ||
        routeLine != null
      ) {
        setPendingSection(section);
        router.push("/");
      } else {
        scrollTo(section);
      }
    },
    [routeProductId, routeCategory, routeCollection, routeLine, router, scrollTo],
  );

  // Открыть карточку товара «на другой странице» в этом же окне
  const openProduct = useCallback(
    (product: Product) => {
      router.push(`/?product=${product.id}`);
    },
    [router],
  );

  // Вернуться на витрину (лого, хлебные крошки «Главная», «Товар не найден»).
  // Логотип всегда ведёт на главную, с какой бы страницы ни кликнули
  const goHome = useCallback(() => {
    if (
      routeProductId != null ||
      routeCategory != null ||
      routeCollection != null ||
      routeLine != null ||
      routeCatalog ||
      routeCart ||
      routeCheckout ||
      routeAccount ||
      routeFavorites
    ) {
      router.push("/");
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [
    routeProductId,
    routeCategory,
    routeCollection,
    routeLine,
    routeCatalog,
    routeCart,
    routeCheckout,
    routeAccount,
    routeFavorites,
    router,
  ]);

  // Клик по баннеру: переход на настроенную цель (товар/категория/коллекция),
  // без цели — к каталогу (старое поведение)
  const handleBannerClick = useCallback(
    (_banner: HeroBanner, href: string | null) => {
      if (href) {
        router.push(href);
      } else {
        scrollTo("catalog");
      }
    },
    [router, scrollTo],
  );

  // Категория из плиток, меню шапки, футера и карточки товара — переход на
  // её отдельную страницу /?category=<slug>; «all» — витрина с каталогом
  const handleSelectCategory = useCallback(
    (slug: string) => {
      if (slug === "all") {
        setCategory("all");
        setPendingSection("catalog");
        router.push("/");
      } else {
        router.push(`/?category=${slug}`);
      }
    },
    [router],
  );

  // Клик по бренду в полосе: линейка → фильтр каталога, переопределение → категория/коллекция
  const handleSelectBrand = useCallback(
    (item: BrandBarItem) => {
      const href = brandBarHref(item);
      if (href) {
        router.push(href);
      } else {
        goCatalog("catalog");
      }
    },
    [router, goCatalog],
  );

  const handleSubmitSearch = useCallback(
    (query: string, source: "manual" | "voice" = "manual") => {
      const trimmed = query.trim();
      setSearch(trimmed);
      setSearchInput(trimmed);
      setSearchSource(source);
      // С главной каталога в DOM нет — сразу переходим на страницу ?catalog=1
      router.push("/?catalog=1");
    },
    [router],
  );

  const clearSearch = useCallback(() => {
    setSearch("");
    setSearchInput("");
    setSearchSource("manual");
  }, []);

  // «В корзину» на витрине: сначала панель выбора получения и подтверждения,
  // само добавление делает AddedToCartDrawer
  const handleAdd = useCallback((product: Product, quantity = 1) => {
    setAddedProduct(product);
    setAddedQuantity(quantity);
    setAddedOpen(true);
  }, []);

  const handleQuickAdd = useCallback(
    (product: Product) => {
      void handleAdd(product, 1);
    },
    [handleAdd],
  );

  const activeCategoryName =
    category === "all" ? null : (categories.find((item) => item.slug === category)?.name ?? null);
  // Каталог: фильтры и сортировка те же, что на странице категории
  const catalogProducts = sortCategoryProducts(
    applyCategoryFilters(products, catalogFilters),
    sort,
  );
  const features = siteSettings?.features ?? DEFAULT_SITE_FEATURES;
  const heroBanners = normalizeHeroBanners(siteSettings);

  // Админ-панель — полноэкранный режим на том же роуте (шапка и футер свои);
  // editTarget открывает отдельную страницу создания/редактирования товара
  if (isAdmin) {
    return <AdminGate editTarget={adminEdit} onExit={() => router.push("/")} />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <Header
        features={features}
        categories={categories}
        activeCategory={routeCategory ?? category}
        onSelectCategory={handleSelectCategory}
        brands={normalizeBrandBar(siteSettings)}
        onSelectBrand={handleSelectBrand}
        cartCount={cart.count}
        onOpenCart={() => router.push("/?cart=1")}
        searchInput={searchInput}
        onSearchInputChange={setSearchInput}
        onSubmitSearch={handleSubmitSearch}
        voiceRetryRef={voiceRetryRef}
        onGoDeals={() => goCatalog("deals")}
        onGoCatalog={() => router.push("/?catalog=1")}
        onGoHome={goHome}
        onGoAccount={() => router.push("/?account=1")}
      />

      <main className="flex-1">
        {resetToken ? (
          <ResetPasswordCard token={resetToken} onDone={() => router.push("/?account=1")} />
        ) : routeProductId != null ? (
          <ProductPage
            key={routeProductId}
            productId={routeProductId}
            cartEnabled={features.cart}
            cart={cart}
            onAdd={(product, quantity) => void handleAdd(product, quantity)}
            onBuyNow={async (product, quantity, delivery) => {
              const ok = await cart.addToCart(product.id, quantity);
              if (ok) {
                router.push(`/?cart=1&delivery=${delivery === "pickup" ? "pickup" : "courier"}`);
              } else {
                toast({
                  title: "Не получилось",
                  description: "Товар не добавлен — попробуйте ещё раз",
                  variant: "destructive",
                });
              }
            }}
            onQuickAdd={handleQuickAdd}
            onOpenProduct={openProduct}
            onGoCategory={handleSelectCategory}
            onGoHome={goHome}
          />
        ) : routeCategory != null ? (
          <CategoryPage
            key={routeCategory}
            mode="category"
            slug={routeCategory}
            categories={categories}
            categoriesReady={categoriesReady}
            cartEnabled={features.cart}
            onQuickAdd={handleQuickAdd}
            onOpenProduct={openProduct}
            onSelectCategory={handleSelectCategory}
            onGoHome={goHome}
            onGoCatalog={() => goCatalog("catalog")}
          />
        ) : routeCollection != null ? (
          <CategoryPage
            key={`collection-${routeCollection}`}
            mode="collection"
            slug={routeCollection}
            categories={categories}
            categoriesReady={categoriesReady}
            cartEnabled={features.cart}
            onQuickAdd={handleQuickAdd}
            onOpenProduct={openProduct}
            onSelectCategory={handleSelectCategory}
            onGoHome={goHome}
            onGoCatalog={() => goCatalog("catalog")}
          />
        ) : routeLine != null ? (
          <CategoryPage
            key={`line-${routeLine}`}
            mode="line"
            slug={routeLine}
            categories={categories}
            categoriesReady={categoriesReady}
            cartEnabled={features.cart}
            onQuickAdd={handleQuickAdd}
            onOpenProduct={openProduct}
            onSelectCategory={handleSelectCategory}
            onGoHome={goHome}
            onGoCatalog={() => goCatalog("catalog")}
          />
        ) : routeCatalog ? (
            <section id="catalog" className="shop-container scroll-mt-32 pb-10 pt-6" aria-label="Каталог товаров">
              <SectionHeader
                title="Каталог кукол"
                subtitle={
                  activeCategoryName
                    ? `Категория «${activeCategoryName}»`
                    : "Выберите категорию или воспользуйтесь поиском"
                }
              />

              <div className="mt-5">
                <CategoryFilterBar
                  allProducts={products}
                  categories={categories}
                  currentCategory={category}
                  onSelectCategory={setCategory}
                  filters={catalogFilters}
                  onFiltersChange={setCatalogFilters}
                  sort={sort}
                  onSortChange={setSort}
                  resultCount={catalogProducts.length}
                />
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {search && (
                  <button
                    type="button"
                    onClick={clearSearch}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#FCE8E8] px-3 text-[13px] font-semibold text-[#CC0000] transition-colors hover:bg-[#FAD9D9]"
                  >
                    Поиск: «{search}»
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                )}
                <p className="text-sm text-gray-500" aria-live="polite">
                  {loading
                    ? "Загружаем каталог…"
                    : `${catalogProducts.length} ${pluralize(catalogProducts.length, "товар", "товара", "товаров")}`}
                </p>
              </div>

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
              ) : catalogProducts.length === 0 ? (
                <div className="mt-8 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-gray-300 py-16 text-center">
                  <SearchX className="size-12 text-gray-300" aria-hidden="true" />
                  <p className="text-base font-bold text-gray-900">Ничего не нашлось</p>
                  <p className="max-w-xs text-sm text-gray-500">
                    {search
                      ? searchSource === "voice"
                        ? `По запросу «${search}» товаров нет. Повторите голосом или измените запрос.`
                        : `По запросу «${search}» товаров нет. Попробуйте изменить запрос или категорию.`
                      : "В этой категории пока пусто. Загляните в другие!"}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                    {search && searchSource === "voice" && (
                      <button
                        type="button"
                        onClick={() => voiceRetryRef.current?.()}
                        className="inline-flex items-center gap-2 rounded-full border border-[#CC0000] bg-white px-6 py-2.5 text-sm font-bold text-[#CC0000] transition-colors hover:bg-[#FCE8E8]"
                      >
                        <Mic className="size-4" aria-hidden="true" />
                        Повторить голосом
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        clearSearch();
                        setCategory("all");
                        setCatalogFilters({ ...EMPTY_CATEGORY_FILTERS });
                        setSort("popular");
                      }}
                      className="rounded-full bg-[#CC0000] px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
                    >
                      Сбросить фильтры
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {catalogProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onOpen={openProduct}
                      onAdd={handleQuickAdd}
                      canAdd={features.cart}
                    />
                  ))}
                </div>
              )}
            </section>
        ) : routeFavorites ? (
          <FavoritesPage
            onContinue={() => router.push("/?catalog=1")}
            onOpenProduct={openProduct}
            onAddProduct={handleQuickAdd}
            canAdd={features.cart}
          />
        ) : routeAccount ? (
          <AccountPage
            view={
              searchParams.get("account") === "settings"
                ? "settings"
                : searchParams.get("account") === "addresses"
                  ? "addresses"
                  : searchParams.get("account") === "about"
                    ? "about"
                    : searchParams.get("account") === "address-form"
                      ? "address-form"
                      : searchParams.get("account") === "reviews"
                        ? "reviews"
                        : searchParams.get("account") === "review"
                          ? "review"
                          : searchParams.get("account") === "orders"
                            ? "orders"
                            : searchParams.get("account") === "order"
                              ? "order"
                              : searchParams.get("account") === "invoices"
                                ? "invoices"
                                : searchParams.get("account") === "invoice"
                                  ? "invoice"
                                  : "overview"
            }
            addressId={
              searchParams.get("account") === "address-form"
                ? Number.parseInt(searchParams.get("address") ?? "", 10) || null
                : null
            }
            productId={
              searchParams.get("account") === "review"
                ? Number.parseInt(searchParams.get("item") ?? "", 10) || null
                : null
            }
            orderId={
              searchParams.get("account") === "order" || searchParams.get("account") === "reviews"
                ? searchParams.get("order")
                : null
            }
            invoiceId={
              searchParams.get("account") === "invoice" ? searchParams.get("invoice") : null
            }
            onNavigate={(next, id) =>
              next === "overview"
                ? router.push("/?account=1")
                : next === "address-form"
                  ? router.push(
                      id
                        ? `/?account=address-form&address=${id}`
                        : "/?account=address-form",
                    )
                  : next === "review"
                    ? router.push(
                        id ? `/?account=review&item=${id}` : "/?account=review",
                      )
                    : router.push(`/?account=${next}`)
            }
            onContinue={() => router.push("/")}
          />
        ) : routeCheckout ? (
          <CheckoutDialog
            cart={cart}
            open
            page
            freeDeliveryEnabled={features.deliveryProgress}
            initialDelivery={searchParams.get("delivery") === "pickup" ? "pickup" : "courier"}
            onOpenChange={(open) => {
              if (!open) router.push("/?cart=1");
            }}
          />
        ) : routeCart ? (
          <CartPage
            cart={cart}
            deliveryProgressEnabled={features.deliveryProgress}
            initialFulfillment={searchParams.get("delivery") === "pickup" ? "pickup" : "delivery"}
            onCheckout={(fulfillment) =>
              router.push(`/?checkout=1&delivery=${fulfillment === "pickup" ? "pickup" : "courier"}`)
            }
            onContinue={() => router.push("/?catalog=1")}
          />
        ) : (
          <>
            <Hero
              onShopNow={() => router.push("/?catalog=1")}
              onBannerClick={handleBannerClick}
              content={heroBanners}
            />
            {/* Настраиваемые блоки главной по шаблону (админка → «Шаблон») */}
            <HomeBlocks
              template={normalizeHomeTemplate(siteSettings)}
              categories={categories}
              activeCategory={category}
              onSelectCategory={handleSelectCategory}
              ribbons={normalizeCollectionRibbons(siteSettings)}
              onOpenCollection={(slug) => router.push(`/?collection=${slug}`)}
              onOpenProduct={openProduct}
              onAddProduct={handleQuickAdd}
              canAdd={features.cart}
            />

          </>
        )}
      </main>

      <Footer categories={categories} onSelectCategory={handleSelectCategory} />

      <AddedToCartDrawer
        product={addedProduct}
        quantity={addedQuantity}
        cart={cart}
        open={addedOpen}
        onOpenChange={setAddedOpen}
        deliveryProgressEnabled={features.deliveryProgress}
        onViewCart={() => {
          setAddedOpen(false);
          setCartOpen(true);
        }}
      />
      <CartDrawer
        cart={cart}
        open={cartOpen}
        onOpenChange={setCartOpen}
        deliveryProgressEnabled={features.deliveryProgress}
        onOpenCartPage={() => {
          setCartOpen(false);
          router.push("/?cart=1");
        }}
      />
    </div>
  );
}

function parseProductId(value: string | null): number | null {
  if (value == null || value === "" || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return id >= 1 ? id : null;
}

/** Слаг категории из ?category= (латиница/цифры/дефис) или null («all» тоже null) */
function parseCategorySlug(value: string | null): string | null {
  if (value == null || value === "" || value === "all") return null;
  return /^[a-z0-9][a-z0-9-]{0,59}$/.test(value) ? value : null;
}

/** Слаг коллекции из ?collection= (латиница/цифры/дефис) или null */
function parseCollectionSlug(value: string | null): string | null {
  if (value == null || value === "") return null;
  return /^[a-z0-9][a-z0-9-]{0,59}$/.test(value) ? value : null;
}

/** Значение линейки из ?line= (useSearchParams уже декодирует) или null */
export function parseLineParam(value: string | null): string | null {
  if (value == null) return null;
  const value_ = value.trim();
  return value_ && value_.length <= 80 ? value_ : null;
}

/** Параметр edit админки: "new" — создание, число — id товара, иначе null (список) */
function parseAdminEdit(value: string | null): "new" | number | null {
  if (value == null) return null;
  if (value === "new") return "new";
  if (/^\d+$/.test(value)) {
    const id = Number(value);
    return id >= 1 ? id : null;
  }
  return null;
}

