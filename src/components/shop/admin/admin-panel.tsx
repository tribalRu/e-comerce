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
  ClipboardList,
  ArrowLeft,
  ImageOff,
  LogOut,
  Moon,
  Package,
  PackageSearch,
  Pencil,
  Plus,
  Search,
  Star,
  Sun,
  Trash2,
  Truck,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { ShopLogo } from "../logo";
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
const themeSubscribers = new Set<() => void>();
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
  const [userTab, setUserTab] = useState<string | null>(null);
  const tab = userTab ?? (mounted && window.location.hash.startsWith("#support") ? "support" : "products");
  const dark = useSyncExternalStore(subscribeTheme, readStoredDark, () => false);
  const setDark = (value: boolean) => writeStoredDark(value);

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

  return (
    <div className={cn("flex min-h-screen flex-col bg-[#F5F5F5]", dark && "dark")} suppressHydrationWarning>
      <header className="sticky top-0 z-40 bg-white shadow-[0_2px_10px_rgba(0,0,0,0.08)]">
        <div className="h-3 bg-[#CC0000]" aria-hidden="true" />
        <div className="shop-container flex min-h-16 flex-wrap items-center gap-3 py-2 sm:h-16 sm:flex-nowrap sm:py-0">
          <button
            type="button"
            onClick={onExit}
            aria-label="Zetashop — вернуться на витрину"
            className="flex shrink-0 items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
          >
            <ShopLogo className="h-14 w-auto sm:h-16" />
          </button>
          <div className="min-w-0">
            <p className="text-sm font-bold leading-tight text-gray-900">Zetashop</p>
            <p className="text-xs text-gray-500">Управление магазином</p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDark(!dark)}
              aria-label={dark ? "Включить светлую тему" : "Включить тёмную тему"}
              className="rounded-full border-gray-300"
            >
              {dark ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
            </Button>
            {ordersAdminUrl ? (
              <Button asChild variant="outline" className="rounded-full border-gray-300">
                <a href={ordersAdminUrl} target="_blank" rel="noopener noreferrer">
                  <ClipboardList className="size-4" aria-hidden="true" />
                  Управление заказами
                </a>
              </Button>
            ) : null}
            {purchasingAdminUrl ? (
              <Button asChild variant="outline" className="rounded-full border-gray-300">
                <a href={purchasingAdminUrl} target="_blank" rel="noopener noreferrer">
                  <Package className="size-4" aria-hidden="true" />
                  Управление закупками
                </a>
              </Button>
            ) : null}
            {ordersTermsUrl ? (
              <Button asChild variant="outline" className="rounded-full border-gray-300">
                <a href={ordersTermsUrl} target="_blank" rel="noopener noreferrer">
                  <Truck className="size-4" aria-hidden="true" />
                  Сроки доставки
                </a>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              onClick={onLogout}
              className="rounded-full border-gray-300"
            >
              <LogOut className="size-4" aria-hidden="true" />
              Выйти
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onExit}
              className="rounded-full border-gray-300"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              На витрину
            </Button>
          </div>
        </div>
      </header>

      <main className="shop-container flex-1 pb-10 pt-6 sm:pt-8">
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
          <>
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">Админ-панель</h1>
            <p className="mt-1 text-sm text-gray-500">
               Товары, баннеры, категории, коллекции и функционал витрины — изменения применяются сразу
            </p>

            <Tabs value={tab} onValueChange={(value) => setUserTab(value)} className="mt-6">
              <TabsList className="h-auto w-full justify-start overflow-x-auto rounded-full bg-[#EBEBEB] p-1 sm:w-auto">
                <TabsTrigger
                  value="products"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Товары
                </TabsTrigger>
                <TabsTrigger
                  value="reviews"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Отзывы
                </TabsTrigger>
                <TabsTrigger
                  value="support"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Поддержка
                </TabsTrigger>
                <TabsTrigger
                  value="import"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Импорт
                </TabsTrigger>
                <TabsTrigger
                  value="dictionary"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Словарь
                </TabsTrigger>
                <TabsTrigger
                  value="spec-dictionary"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Справочник
                </TabsTrigger>
                <TabsTrigger
                  value="banners"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Баннеры
                </TabsTrigger>
                <TabsTrigger
                  value="brands"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Бренды
                </TabsTrigger>
                <TabsTrigger
                  value="categories"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Категории
                </TabsTrigger>
                <TabsTrigger
                  value="collections"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Коллекции
                </TabsTrigger>
                <TabsTrigger
                  value="features"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Функционал
                </TabsTrigger>
                <TabsTrigger
                  value="template"
                  className="rounded-full px-4 py-2 text-sm font-semibold data-[state=active]:bg-white"
                >
                  Шаблон
                </TabsTrigger>
              </TabsList>

              {/* ============ Товары ============ */}
              <TabsContent value="products" className="mt-5">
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
              <TabsContent value="reviews" className="mt-5">
                <ReviewsTab products={products ?? []} />
              </TabsContent>

              {/* ============ Поддержка ============ */}
              <TabsContent value="support" className="mt-5">
                <SupportTab />
              </TabsContent>

              {/* ============ Импорт ============ */}
              <TabsContent value="import" className="mt-5">
                <ImportsTab onOpenProduct={goEditId} onImportsSettled={loadProducts} />
              </TabsContent>

              {/* ============ Словарь ============ */}
              <TabsContent value="dictionary" className="mt-5">
                <SpecAliasesTab />
              </TabsContent>

              {/* ============ Справочник ============ */}
              <TabsContent value="spec-dictionary" className="mt-5">
                <SpecDictionaryTab />
              </TabsContent>

              {/* ============ Баннеры ============ */}
              <TabsContent value="banners" className="mt-5">
                <StoreBannersTab
                  settings={settings}
                  onSaved={loadSettings}
                  categories={categories ?? []}
                  collections={collections ?? []}
                />
              </TabsContent>

              {/* ============ Бренды (полоса под меню) ============ */}
              <TabsContent value="brands" className="mt-5">
                <BrandsTab
                  settings={settings}
                  onSaved={loadSettings}
                  categories={categories ?? []}
                  collections={collections ?? []}
                />
              </TabsContent>

              {/* ============ Категории ============ */}
              <TabsContent value="categories" className="mt-5">
                <CategoriesTab categories={categories} onChanged={handleCategoriesChanged} />
              </TabsContent>

              {/* ============ Коллекции ============ */}
              <TabsContent value="collections" className="mt-5">
                <CollectionsTab collections={collections} onChanged={handleCollectionsChanged} settings={settings} onSaved={loadSettings} />
              </TabsContent>

              {/* ============ Функционал ============ */}
              <TabsContent value="features" className="mt-5">
                <StoreSettingsTab settings={settings} onSaved={loadSettings} />
              </TabsContent>

              {/* ============ Шаблон ============ */}
              <TabsContent value="template" className="mt-5">
                <TemplateTab settings={settings} onSaved={loadSettings} />
              </TabsContent>
            </Tabs>
          </>
        )}
      </main>

      <footer className="mt-auto border-t border-gray-200 bg-white">
        <div className="shop-container flex flex-wrap items-center justify-between gap-2 py-4 text-xs text-gray-400">
          <span>Админ-панель Zetashop · демо-режим без авторизации</span>
          <button
            type="button"
            onClick={onExit}
            className="rounded-sm font-medium text-gray-500 transition-colors hover:text-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
          >
            Вернуться в магазин →
          </button>
        </div>
      </footer>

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
