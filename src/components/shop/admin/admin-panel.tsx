"use client";

// Админ-панель Zetashop — виртуальные роуты на единственном URL `/`:
//   /?admin=1            — панель: «Товары» (таблица: поиск, фильтр статуса,
//                          черновики импорта, удаление с подтверждением),
//                          «Импорт» (ссылки, очередь и статусы импорта),
//                          «Баннеры» (редактор слайдера главной), «Бренды»
//                          (полоса брендов под меню), «Категории»
//                          (создание, правка, порядок, удаление пустых), «Коллекции»
//                          (серии/тематики: список, назначение товаров) и «Функционал»
//                          (переключатели витрины)
//   /?admin=1&edit=new   — отдельная страница создания товара (ProductEditPage)
//   /?admin=1&edit=<id>  — отдельная страница редактирования товара
// Создание/редактирование — полноэкранная страница с большим набором полей и
// менеджером фотографий (загрузка с компьютера, порядок, главная фото).
// Все данные — через API: /api/products, /api/categories, /api/collections, /api/settings.
// Изменения сразу применяются на витрине (она перечитывает их после возврата).

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  ImageOff,
  Menu,
  Moon,
  PackageSearch,
  Pencil,
  Plus,
  Search,
  Star,
  Sun,
  Trash2,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { AdminSidebar, type AdminTab } from "./admin-sidebar";
import { BrandsTab } from "./brands-tab";
import { StoreBannersTab } from "./banners-tab";
import { CategoriesTab } from "./categories-tab";
import { CollectionsTab } from "./collections-tab";
import { TemplateTab } from "./template-tab";
import { ProductEditPage } from "./product-edit-page";
import { ImportsTab } from "./imports-tab";
import { ReviewsTab } from "./reviews-tab";
import { SupportTab } from "./support-tab";
import { formatOriginalPrice } from "./import-status";
import { SpecAliasesTab } from "./spec-aliases-tab";
import { SpecDictionaryTab } from "./spec-dictionary-tab";
import { StoreSettingsTab } from "./settings-tab";
import { BADGE_LABELS, formatPrice, pluralize } from "../utils";
import type { CategoryWithCount, CollectionWithCount, Product, SiteSettings } from "../types";

const BADGE_CHIP_STYLES: Record<string, string> = {
  hit: "bg-[#FCE8E8] text-[#CC0000]",
  new: "bg-emerald-50 text-emerald-700",
  sale: "bg-gray-100 text-gray-700",
  deal: "bg-gray-900 text-white",
};

// Тема админки хранится в localStorage. Читаем её через useSyncExternalStore:
// при гидратации React берёт серверное значение (светлая), а после — актуальное
// клиентское, без расхождения разметки. Ленивый useState с чтением localStorage
// давал hydration mismatch: в тёмной теме страница оставалась пустой.
const THEME_KEY = "admin-theme";
const SIDEBAR_COLLAPSED_KEY = "admin-sidebar-collapsed";
const themeSubscribers = new Set<() => void>();
const sidebarSubscribers = new Set<() => void>();
const subscribeNoop = () => () => {};

function subscribeTheme(listener: () => void) {
  themeSubscribers.add(listener);
  return () => {
    themeSubscribers.delete(listener);
  };
}

function readStoredDark(): boolean {
  try {
    return window.localStorage.getItem(THEME_KEY) === "dark";
  } catch {
    return false;
  }
}

function writeStoredDark(dark: boolean) {
  try {
    window.localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
  } catch {
    /* игнорируем */
  }
  themeSubscribers.forEach((listener) => listener());
}

function subscribeSidebar(listener: () => void) {
  sidebarSubscribers.add(listener);
  return () => {
    sidebarSubscribers.delete(listener);
  };
}

function readStoredSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeStoredSidebarCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    /* игнорируем */
  }
  sidebarSubscribers.forEach((listener) => listener());
}

interface AdminPanelProps {
  /** null — список (панель); "new" | id — открыт редактор товара */
  editTarget: "new" | number | null;
  onExit: () => void;
  /** Выход из админки: POST /api/admin/logout и возврат к форме входа */
  onLogout: () => void;
}

// Ссылки на админки соседних сервисов: тот же хост, порт сервиса, cookie
// km_admin общая для портов. Базовый адрес можно переопределить env-переменной.
function serviceAdminUrl(port: string, path: string, configured = ""): string {
  const base = configured.trim().replace(/\/+$/, "");
  if (base) return `${base}${path}`;
  if (typeof window === "undefined") return "";
  const url = new URL(window.location.href);
  url.port = port;
  url.pathname = path;
  url.search = "";
  url.hash = "";
  return url.toString();
}

const readOrdersAdminUrl = () =>
  serviceAdminUrl("3002", "/", process.env.NEXT_PUBLIC_ORDERS_ADMIN_URL);
const readOrdersTermsUrl = () =>
  serviceAdminUrl(
    "3002",
    "/delivery-terms",
    process.env.NEXT_PUBLIC_ORDERS_ADMIN_URL,
  );
const readPurchasingAdminUrl = () =>
  serviceAdminUrl("3003", "/", process.env.NEXT_PUBLIC_PURCHASING_ADMIN_URL);

const subscribeServiceAdminUrl = () => () => {};
const emptyServiceAdminUrl = () => "";

function AdminPageHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="mb-5">
      <h1 className="text-2xl font-bold tracking-tight text-gray-900">{title}</h1>
      <p className="mt-1 text-sm text-gray-500">{description}</p>
    </div>
  );
}

export function AdminPanel({ editTarget, onExit, onLogout }: AdminPanelProps) {
  const { toast } = useToast();
  const router = useRouter();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [categories, setCategories] = useState<CategoryWithCount[] | null>(null);
  const [collections, setCollections] = useState<CollectionWithCount[] | null>(null);
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "published" | "draft">("all");
  const [deleting, setDeleting] = useState<Product | null>(null);
  const ordersAdminUrl = useSyncExternalStore(
    subscribeServiceAdminUrl,
    readOrdersAdminUrl,
    emptyServiceAdminUrl,
  );
  const ordersTermsUrl = useSyncExternalStore(
    subscribeServiceAdminUrl,
    readOrdersTermsUrl,
    emptyServiceAdminUrl,
  );
  const purchasingAdminUrl = useSyncExternalStore(
    subscribeServiceAdminUrl,
    readPurchasingAdminUrl,
    emptyServiceAdminUrl,
  );
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const [userTab, setUserTab] = useState<AdminTab | null>(null);
  const tab: AdminTab =
    userTab ?? (mounted && window.location.hash.startsWith("#support") ? "support" : "products");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const dark = useSyncExternalStore(subscribeTheme, readStoredDark, () => false);
  const setDark = (value: boolean) => writeStoredDark(value);
  const sidebarCollapsed = useSyncExternalStore(
    subscribeSidebar,
    readStoredSidebarCollapsed,
    () => false,
  );
  const activeTab: AdminTab = editTarget !== null ? "products" : tab;

  // В тёмной теме подмешиваем .dark на <html>: Radix-порталы (диалоги, поповеры,
  // тосты) рендерятся прямо в body — вне контейнера админки, поэтому без класса
  // на html остаются светлыми (белый фон диалога в тёмной теме). Подложка под
  // оверлеем темнеет заодно через глобальный `.dark { background-color… }`.
  // При размонтировании/снятии темы класс откатывается — витрина не затрагивается.
  useEffect(() => {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    root.classList.toggle("dark", dark);
    return () => {
      if (!wasDark) root.classList.remove("dark");
    };
  }, [dark]);

  const loadProducts = useCallback(() => {
    // includeDrafts=1 — админ видит и черновики импорта (витрина их не получает)
    fetch("/api/products?sort=new&includeDrafts=1")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: Product[]) => setProducts(data))
      .catch(() => setProducts([]));
  }, []);

  const loadSettings = useCallback(() => {
    fetch("/api/settings")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: SiteSettings) => setSettings(data))
      .catch(() => {});
  }, []);

  const loadCategories = useCallback(() => {
    // includeDrafts=1 — счётчики админки учитывают и черновики импорта
    fetch("/api/categories?includeDrafts=1")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: CategoryWithCount[]) => setCategories(data))
      .catch(() => setCategories([]));
  }, []);

  const loadCollections = useCallback(() => {
    // includeDrafts=1 — счётчики админки учитывают и черновики импорта
    fetch("/api/collections?includeDrafts=1")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: CollectionWithCount[]) => setCollections(data))
      .catch(() => setCollections([]));
  }, []);

  // Коллекции изменились (создание/правка/порядок/удаление): перечитываем их и
  // товары — состав коллекций в строках и предыдущий каталог для диалога
  const handleCollectionsChanged = useCallback(() => {
    loadCollections();
    loadProducts();
  }, [loadCollections, loadProducts]);

  // Категории изменились (создание/правка/порядок/удаление): перечитываем их и
  // товары — в строках товаров вложены названия категорий
  const handleCategoriesChanged = useCallback(() => {
    loadCategories();
    loadProducts();
  }, [loadCategories, loadProducts]);

  useEffect(() => {
    loadProducts();
    loadSettings();
    loadCategories();
    loadCollections();
  }, [loadProducts, loadSettings, loadCategories, loadCollections]);

  // Заголовок вкладки — режим админки (восстанавливаем при уходе); редактор
  // товара задаёт свой титул здесь же (единая точка управления)
  useEffect(() => {
    const previous = document.title;
    document.title =
      editTarget === null
        ? "Админ-панель — Zetashop"
        : editTarget === "new"
          ? "Новый товар — Zetashop"
          : "Редактирование товара — Zetashop";
    return () => {
      document.title = previous;
    };
  }, [editTarget]);

  const draftCount = useMemo(
    () => (products ?? []).filter((product) => product.status === "draft").length,
    [products],
  );

  const filtered = useMemo(() => {
    if (products === null) return null;
    const q = query.trim().toLowerCase();
    return products.filter((product) => {
      if (statusFilter === "draft" && product.status !== "draft") return false;
      if (statusFilter === "published" && product.status === "draft") return false;
      if (!q) return true;
      return (
        product.name.toLowerCase().includes(q) || product.brand.toLowerCase().includes(q)
      );
    });
  }, [products, query, statusFilter]);

  const confirmDelete = async () => {
    const product = deleting;
    if (!product) return;
    setDeleting(null);
    try {
      const res = await fetch(`/api/products/${product.id}`, { method: "DELETE" });
      if (res.ok) {
        setProducts((list) => (list ? list.filter((item) => item.id !== product.id) : list));
        toast({ title: "Товар удалён", description: product.name });
      } else {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        toast({
          title: "Не удалось удалить",
          description: data?.error ?? "Попробуйте ещё раз",
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: "Не удалось удалить",
        description: "Сервер недоступен — попробуйте ещё раз",
        variant: "destructive",
      });
    }
  };

  // Навигация по виртуальным роутам админки (работают Назад/Вперёд браузера)
  const goList = useCallback(() => router.push("/?admin=1"), [router]);
  const goCreate = useCallback(() => router.push("/?admin=1&edit=new"), [router]);
  const goEditId = useCallback(
    (productId: number) => router.push(`/?admin=1&edit=${productId}`),
    [router],
  );
  const goEdit = useCallback(
    (product: Product) => goEditId(product.id),
    [goEditId],
  );

  const handleTabChange = useCallback(
    (next: AdminTab) => {
      setUserTab(next);
      setMobileNavOpen(false);
      if (editTarget !== null) router.push("/?admin=1");
    },
    [editTarget, router],
  );

  return (
    <div className={cn("min-h-screen bg-[#F5F5F5]", dark && "dark")} suppressHydrationWarning>
      <div className="flex min-h-screen">
        <AdminSidebar
          className={cn(
            "hidden xl:flex",
            sidebarCollapsed ? "w-[72px]" : "w-[244px]",
          )}
          activeTab={activeTab}
          onTabChange={handleTabChange}
          ordersUrl={ordersAdminUrl}
          purchasingUrl={purchasingAdminUrl}
          deliveryTermsUrl={ordersTermsUrl}
          dark={dark}
          onToggleTheme={() => setDark(!dark)}
          collapsed={sidebarCollapsed}
          onToggleCollapsed={() => writeStoredSidebarCollapsed(!sidebarCollapsed)}
          onExit={onExit}
          onLogout={onLogout}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-gray-200 bg-white/95 px-3 backdrop-blur sm:px-4 xl:hidden dark:border-white/10 dark:bg-[#18181b]/95">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Открыть меню админки"
              className="inline-flex size-9 items-center justify-center rounded-lg text-gray-700 transition-colors hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40 dark:text-gray-200 dark:hover:bg-white/10"
            >
              <Menu className="size-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onExit}
              className="text-lg font-bold tracking-tight text-gray-900"
            >
              Zetashop
            </button>
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDark(!dark)}
                aria-label={dark ? "Включить светлую тему" : "Включить тёмную тему"}
                className="inline-flex size-9 items-center justify-center rounded-lg text-gray-700 transition-colors hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40 dark:text-gray-200 dark:hover:bg-white/10"
              >
                {dark ? (
                  <Sun className="size-4" aria-hidden="true" />
                ) : (
                  <Moon className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </header>

          <main className="flex-1 px-4 py-5 sm:px-6 xl:px-8 xl:py-7">
            <div className="mx-auto w-full max-w-[1600px]">
              {editTarget !== null ? (
                <ProductEditPage
                  key={editTarget}
                  editId={editTarget}
                  categories={categories ?? []}
                  collections={collections ?? []}
                  onBack={goList}
                  onSaved={loadProducts}
                />
              ) : !mounted ? (
                <div className="min-h-[240px]" aria-hidden="true" />
              ) : (
                <Tabs value={tab} onValueChange={(value) => handleTabChange(value as AdminTab)}>

                  {/* ============ Товары ============ */}
                  <TabsContent value="products" className="mt-0">
                    <AdminPageHeader
                      title="Товары"
                      description="Каталог, цены, остатки и публикация на витрине."
                    />
                    <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative w-full min-w-0 max-w-sm flex-1">
                      <Search
                        className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-gray-400"
                        aria-hidden="true"
                      />
                      <label htmlFor="admin-products-search" className="sr-only">
                        Поиск товаров
                      </label>
                      <Input
                        id="admin-products-search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Поиск по названию или бренду"
                        className="h-10 rounded-full border-transparent bg-[#F7F7F7] pl-9 text-sm"
                      />
                    </div>
                    <div
                      role="group"
                      aria-label="Фильтр товаров по статусу"
                      className="flex flex-wrap items-center gap-1 rounded-full bg-[#F0F0F0] p-1"
                    >
                      {(
                        [
                          { value: "all", label: "Все" },
                          { value: "published", label: "Опубликованные" },
                          { value: "draft", label: `Черновики (${draftCount})` },
                        ] as const
                      ).map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setStatusFilter(option.value)}
                          aria-pressed={statusFilter === option.value}
                          className={cn(
                            "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30",
                            statusFilter === option.value
                              ? "bg-white text-gray-900 shadow-sm"
                              : "text-gray-500 hover:text-gray-800",
                          )}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                    <Button
                      type="button"
                      onClick={goCreate}
                      className="ml-auto h-10 rounded-full bg-[#CC0000] px-4 text-white hover:bg-[#A80000]"
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      Добавить товар
                    </Button>
                  </div>

                  <div className="mt-4">
                    {filtered === null ? (
                      <div className="space-y-2.5">
                        {Array.from({ length: 6 }, (_, index) => (
                          <Skeleton key={index} className="h-14 w-full rounded-lg" />
                        ))}
                      </div>
                    ) : filtered.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-gray-300 py-12 text-center">
                        <PackageSearch className="size-10 text-gray-300" aria-hidden="true" />
                        <p className="text-sm font-bold text-gray-900">
                          {query
                            ? "Ничего не нашлось"
                            : statusFilter === "draft"
                              ? "Черновиков пока нет"
                              : statusFilter === "published"
                                ? "Опубликованных товаров нет"
                                : "Товаров пока нет"}
                        </p>
                        <p className="max-w-xs text-xs text-gray-500">
                          {query || statusFilter !== "all"
                            ? "Попробуйте изменить запрос или фильтр."
                            : "Добавьте первый товар — он сразу появится на витрине."}
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-hidden rounded-lg border border-gray-200">
                        <div className="thin-scrollbar max-h-[65vh] overflow-y-auto">
                          <Table>
                            <TableHeader>
                              <TableRow className="hover:bg-transparent">
                                <TableHead className="w-[72px]">Фото</TableHead>
                                <TableHead>Название</TableHead>
                                <TableHead className="hidden md:table-cell">Категория</TableHead>
                                <TableHead>Цена</TableHead>
                                <TableHead className="hidden sm:table-cell">Остаток</TableHead>
                                <TableHead className="hidden lg:table-cell">Метка</TableHead>
                                <TableHead className="hidden w-[64px] lg:table-cell">Хит</TableHead>
                                <TableHead className="w-[104px] text-right">Действия</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {filtered.map((product) => (
                                <TableRow key={product.id} className="cursor-default">
                                  <TableCell>
                                    <div className="relative flex size-12 items-center justify-center overflow-hidden rounded-lg bg-[#F7F7F7] ring-1 ring-gray-200/70">
                                      {product.image ? (
                                        <Image
                                          src={product.image}
                                          alt=""
                                          fill
                                          sizes="48px"
                                          unoptimized
                                          className="object-contain"
                                        />
                                      ) : (
                                        <ImageOff
                                          className="size-5 text-gray-300"
                                          aria-label="Нет фотографии"
                                        />
                                      )}
                                    </div>
                                  </TableCell>
                                  <TableCell className="max-w-[220px] sm:max-w-[280px]">
                                    <div className="flex min-w-0 items-center gap-1.5">
                                      <p className="truncate text-sm font-semibold text-gray-900">
                                        {product.name}
                                      </p>
                                      {product.status === "draft" ? (
                                        <span className="shrink-0 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
                                          Черновик
                                        </span>
                                      ) : null}
                                    </div>
                                    <p className="mt-0.5 truncate text-xs text-gray-500">
                                      {product.brand}
                                    </p>
                                  </TableCell>
                                  <TableCell className="hidden text-sm text-gray-600 md:table-cell">
                                    {product.category.name}
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap">
                                    <p className="text-sm font-bold text-gray-900">
                                      {formatPrice(product.price)}
                                    </p>
                                    {product.originalPrice != null ? (
                                      <p className="text-xs text-gray-400">
                                        {formatOriginalPrice(
                                          product.originalPrice,
                                          product.originalCurrency,
                                        )}{" "}
                                        (источник)
                                      </p>
                                    ) : null}
                                    {product.oldPrice ? (
                                      <p className="text-xs text-gray-400 line-through">
                                        {formatPrice(product.oldPrice)}
                                      </p>
                                    ) : null}
                                  </TableCell>
                                  <TableCell className="hidden sm:table-cell">
                                    <span
                                      className={cn(
                                        "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                                        product.stock === 0
                                          ? "bg-[#FCE8E8] text-[#CC0000]"
                                          : product.stock <= 12
                                            ? "bg-amber-50 text-amber-700"
                                            : "bg-gray-100 text-gray-600",
                                      )}
                                    >
                                      {product.stock === 0 ? "Нет в наличии" : `${product.stock} шт.`}
                                    </span>
                                  </TableCell>
                                  <TableCell className="hidden lg:table-cell">
                                    {product.badge ? (
                                      <span
                                        className={cn(
                                          "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                                          BADGE_CHIP_STYLES[product.badge] ?? "bg-gray-100 text-gray-600",
                                        )}
                                      >
                                        {BADGE_LABELS[product.badge] ?? product.badge}
                                      </span>
                                    ) : (
                                      <span className="text-xs text-gray-300">—</span>
                                    )}
                                  </TableCell>
                                  <TableCell className="hidden lg:table-cell">
                                    {product.featured ? (
                                      <Star
                                        className="size-4 fill-amber-400 text-amber-400"
                                        aria-label="Показывается в хитах продаж"
                                      />
                                    ) : (
                                      <span className="text-xs text-gray-300">—</span>
                                    )}
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <div className="flex justify-end gap-1">
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => goEdit(product)}
                                        aria-label={`Редактировать: ${product.name}`}
                                        className="size-9 rounded-full text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                                      >
                                        <Pencil className="size-4" aria-hidden="true" />
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => setDeleting(product)}
                                        aria-label={`Удалить: ${product.name}`}
                                        className="size-9 rounded-full text-[#CC0000] hover:bg-[#FCE8E8] hover:text-[#A80000]"
                                      >
                                        <Trash2 className="size-4" aria-hidden="true" />
                                      </Button>
                                    </div>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      </div>
                    )}
                  </div>

                  <p className="mt-3 text-xs text-gray-400" aria-live="polite">
                    {filtered === null
                      ? "Загружаем…"
                      : `${filtered.length} ${pluralize(filtered.length, "товар", "товара", "товаров")}`}{" "}
                    · изменения сразу видны на витрине
                  </p>
                </div>
              </TabsContent>

              {/* ============ Отзывы ============ */}
              <TabsContent value="reviews" className="mt-0">
                <AdminPageHeader
                  title="Отзывы"
                  description="Модерация отзывов покупателей."
                />
                <ReviewsTab products={products ?? []} />
              </TabsContent>

              {/* ============ Поддержка ============ */}
              <TabsContent value="support" className="mt-0">
                <SupportTab />
              </TabsContent>

              {/* ============ Импорт ============ */}
              <TabsContent value="import" className="mt-0">
                <AdminPageHeader
                  title="Импорт"
                  description="Добавление товаров из внешних источников."
                />
                <ImportsTab onOpenProduct={goEditId} onImportsSettled={loadProducts} />
              </TabsContent>

              {/* ============ Словарь ============ */}
              <TabsContent value="dictionary" className="mt-0">
                <AdminPageHeader
                  title="Словарь"
                  description="Алиасы характеристик EN→RU для импорта."
                />
                <SpecAliasesTab />
              </TabsContent>

              {/* ============ Справочник ============ */}
              <TabsContent value="spec-dictionary" className="mt-0">
                <AdminPageHeader
                  title="Справочник"
                  description="Значения характеристик для карточек товаров."
                />
                <SpecDictionaryTab />
              </TabsContent>

              {/* ============ Баннеры ============ */}
              <TabsContent value="banners" className="mt-0">
                <AdminPageHeader
                  title="Баннеры"
                  description="Слайдер на главной странице витрины."
                />
                <StoreBannersTab
                  settings={settings}
                  onSaved={loadSettings}
                  categories={categories ?? []}
                  collections={collections ?? []}
                />
              </TabsContent>

              {/* ============ Бренды (полоса под меню) ============ */}
              <TabsContent value="brands" className="mt-0">
                <AdminPageHeader
                  title="Бренды"
                  description="Полоса брендов под меню витрины."
                />
                <BrandsTab
                  settings={settings}
                  onSaved={loadSettings}
                  categories={categories ?? []}
                  collections={collections ?? []}
                />
              </TabsContent>

              {/* ============ Категории ============ */}
              <TabsContent value="categories" className="mt-0">
                <AdminPageHeader
                  title="Категории"
                  description="Разделы каталога, их порядок и показ на главной."
                />
                <CategoriesTab categories={categories} onChanged={handleCategoriesChanged} />
              </TabsContent>

              {/* ============ Коллекции ============ */}
              <TabsContent value="collections" className="mt-0">
                <AdminPageHeader
                  title="Коллекции"
                  description="Подборки товаров и серии."
                />
                <CollectionsTab
                  collections={collections}
                  onChanged={handleCollectionsChanged}
                  settings={settings}
                  onSaved={loadSettings}
                />
              </TabsContent>

              {/* ============ Функционал ============ */}
              <TabsContent value="features" className="mt-0">
                <AdminPageHeader
                  title="Функционал"
                  description="Переключатели возможностей витрины."
                />
                <StoreSettingsTab settings={settings} onSaved={loadSettings} />
              </TabsContent>

              {/* ============ Шаблон ============ */}
                <TabsContent value="template" className="mt-0">
                  <AdminPageHeader
                    title="Шаблоны"
                    description="Шаблоны форм товаров для брендов."
                  />
                  <TemplateTab settings={settings} onSaved={loadSettings} />
                </TabsContent>
              </Tabs>
              )}
            </div>
          </main>
        </div>
      </div>

      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent
          side="left"
          className="w-[264px] gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground sm:max-w-[264px]"
        >
          <SheetTitle className="sr-only">Меню админки</SheetTitle>
          <AdminSidebar
            drawer
            activeTab={activeTab}
            onTabChange={handleTabChange}
            ordersUrl={ordersAdminUrl}
            purchasingUrl={purchasingAdminUrl}
            deliveryTermsUrl={ordersTermsUrl}
            dark={dark}
            onToggleTheme={() => setDark(!dark)}
            onExit={() => {
              setMobileNavOpen(false);
              onExit();
            }}
            onLogout={onLogout}
            onNavigate={() => setMobileNavOpen(false)}
          />
        </SheetContent>
      </Sheet>

      {/* Подтверждение удаления */}
      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить товар?</AlertDialogTitle>
            <AlertDialogDescription>
              «{deleting?.name}» исчезнет из каталога и с витрины. Действие необратимо.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void confirmDelete()}
              className="bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
