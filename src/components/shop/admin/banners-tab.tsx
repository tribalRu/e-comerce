"use client";

// Раздел «Баннеры» админ-панели — редактор баннеров главной страницы.
// Баннер — постер + текстовый блок поверх него (клик по баннеру и по кнопке
// ведут на одну цель):
//   • список баннеров (добавление, дублирование, удаление, порядок);
//   • постер каждого баннера (загрузка кнопкой и перетаскиванием, библиотека,
//     возврат стандартного);
//   • надпись: две строки (крупная + мелкая), кнопка («Купить» / «Предзаказ»
//     или без кнопки), положение блока слева/справа;
//   • анимация: постер (без / зум / панорама) + текстовый блок выезжает со
//     своей стороны после того, как слайд встал на место;
//   • скорость автоматической смены. На экране всегда один баннер;
//   • живое превью — тот же компонент, что на витрине (реальный вид и анимация),
//     с переключением «компьютер / телефон».
// Сохранение — одна кнопка: PUT /api/settings { banners: { items, visible, interval } }.
// Ранее редактор жил внутри вкладки «Функционал и баннеры» (settings-tab.tsx),
// теперь это отдельный пункт меню — переключатели функционала остались там.
// Старые текстовые поля (kicker/title/subtitle/ctaText) и оформление текста
// сохраняются в хранилище для совместимости, но в UI не используются.

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  GripVertical,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Eye,
  Gauge,
  ImagePlus,
  Images,
  Link2,
  Loader2,
  Megaphone,
  Monitor,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Trash2,
  UploadCloud,
} from "lucide-react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { LibraryModal, libraryFileName, type LibraryImage } from "./library-modal";
import { HeroBannerCarousel } from "../hero-carousel";
import {
  DEFAULT_BANNER_LINK,
  DEFAULT_BANNER_STYLE,
  DEFAULT_HERO_BANNERS,
  DEFAULT_HERO_IMAGE,
  HERO_INTERVAL_MAX,
  HERO_INTERVAL_MIN,
  MAX_HERO_BANNERS,
  normalizeBannerLink,
  rawBannerLinkType,
  normalizeHeroBanners,
} from "../types";
import { formatPrice, pluralize } from "../utils";
import type {
  BannerLinkType,
  CategoryWithCount,
  CollectionWithCount,
  HeroBanner,
  Product,
  SiteSettings,
} from "../types";

/** Максимальный размер постера (валидация сервера — 8 МБ) */
const MAX_FILE_SIZE = 8 * 1024 * 1024;

/** Допустимые MIME-типы загрузки (контракт POST /api/upload/hero) */
const ACCEPTED_MIME = ["image/png", "image/jpeg", "image/webp", "image/avif", "image/gif"];

type PreviewDevice = "desktop" | "mobile";

/** Варианты анимации постера: камера движется, статичный кадр — нет.
 *  GIF/WEBP-постеры двигаются сами и не требуют этих настроек. */
const ANIMATE_OPTIONS: { value: string; label: string }[] = [
  { value: "none", label: "Без анимации" },
  { value: "zoom", label: "Медленный зум" },
  { value: "pan", label: "Панорама" },
];

/** Цели перехода по клику (те же значения, что валидирует /api/settings) */
const LINK_TYPE_OPTIONS: { value: BannerLinkType; label: string }[] = [
  { value: "none", label: "Никуда" },
  { value: "product", label: "Товар" },
  { value: "category", label: "Категория" },
  { value: "collection", label: "Коллекция" },
];

/** Подписи скринридерам/апи по типу цели перехода */
const LINK_TYPE_LABELS: Record<BannerLinkType, string> = {
  none: "Без перехода",
  product: "Товар",
  category: "Категория",
  collection: "Коллекция",
};

/** Одна цель перехода в выпадающем списке */
interface LinkTargetOption {
  value: string;
  label: string;
  hint?: string;
}

/** Уникальный id нового баннера без зависимости от crypto.randomUUID */
function newBannerId(): string {
  return `hero-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

interface StoreBannersTabProps {
  settings: SiteSettings | null;
  /** перечитать настройки после успешного сохранения */
  onSaved: () => void;
  /** категории магазина — цели перехода «Категория» */
  categories: CategoryWithCount[];
  /** коллекции магазина — цели перехода «Коллекция» */
  collections: CollectionWithCount[];
}

export function StoreBannersTab({
  settings,
  onSaved,
  categories,
  collections,
}: StoreBannersTabProps) {
  // Пока настройки не загрузились — скелетон. Редактор монтируется только с
  // готовыми данными, поэтому начальное состояние формы берётся из props без
  // синхронизации через эффект (и правки не сбрасываются при перечитывании).
  if (!settings) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-16 w-full rounded-xl" />
        ))}
      </div>
    );
  }
  return (
    <StoreBannersEditor
      settings={settings}
      onSaved={onSaved}
      categories={categories}
      collections={collections}
    />
  );
}

function StoreBannersEditor({
  settings,
  onSaved,
  categories,
  collections,
}: {
  settings: SiteSettings;
  onSaved: () => void;
  categories: CategoryWithCount[];
  collections: CollectionWithCount[];
}) {
  const { toast } = useToast();
  const [initialBanners] = useState(() => normalizeHeroBanners(settings));

  // Баннеры: локальная копия для редактора и превью. Витрина всегда показывает
  // один баннер за раз — настройка «сколько баннеров на экране» не нужна
  const [banners, setBanners] = useState<HeroBanner[]>(initialBanners.items);
  const [heroInterval, setHeroInterval] = useState(initialBanners.interval);
  const [selectedId, setSelectedId] = useState(
    initialBanners.items[0]?.id ?? DEFAULT_HERO_BANNERS.items[0].id
  );
  const [previewDevice, setPreviewDevice] = useState<PreviewDevice>("desktop");
  const [savingBanners, setSavingBanners] = useState(false);

  // Товары магазина — цели перехода «Товар» в редакторе выбранного баннера
  const [products, setProducts] = useState<Product[]>([]);
  useEffect(() => {
    // includeDrafts=1 — в выборе цели баннера доступны и черновики
    fetch("/api/products?sort=new&includeDrafts=1")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: Product[]) => setProducts(data))
      .catch(() => {});
  }, []);

  // Постер выбранного баннера: загрузка с компьютера (blob-превью на время запроса)
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [posterUpload, setPosterUpload] = useState<{ bannerId: string; preview: string } | null>(
    null
  );
  const [dragActive, setDragActive] = useState(false);
  const dragDepth = useRef(0);
  const [posterLibraryOpen, setPosterLibraryOpen] = useState(false);
  const [posterLibrary, setPosterLibrary] = useState<LibraryImage[]>([]);
  const [posterDeleting, setPosterDeleting] = useState(false);
  /** Что собираемся удалить из библиотеки постеров (для подтверждения) */
  const [posterDeleteTarget, setPosterDeleteTarget] = useState<string[] | null>(null);

  // Библиотека постеров (готовые экраны баннеров; стандартный добавляется отдельно)
  const reloadPosters = useCallback(() => {
    fetch("/api/images?dir=hero&meta=1")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { images: LibraryImage[] }) => setPosterLibrary(data.images))
      .catch(() => {});
  }, []);

  useEffect(() => {
    reloadPosters();
  }, [reloadPosters]);

  // Модалка библиотеки: стандартный постер + загруженные экраны
  const assignedPosterUrls = useMemo(
    () => new Set(banners.map((banner) => banner.image.trim() || DEFAULT_HERO_IMAGE)),
    [banners],
  );
  const posterLibraryItems = useMemo<LibraryImage[]>(
    () => [
      { url: DEFAULT_HERO_IMAGE, addedAt: "", usedBy: "Стандартный постер" },
      ...posterLibrary,
    ],
    [posterLibrary],
  );
  const freePosterCount = useMemo(
    () => posterLibraryItems.filter((image) => image.usedBy === null && !assignedPosterUrls.has(image.url)).length,
    [posterLibraryItems, assignedPosterUrls],
  );
  const deletePosterImages = async (names: string[]) => {
    if (posterDeleting) return;
    setPosterDeleting(true);
    try {
      const response = await fetch("/api/images", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names }),
      });
      const body = (await response.json().catch(() => null)) as
        | { deleted?: number; skipped?: { name: string; reason: string }[]; error?: string }
        | null;
      if (!response.ok) {
        toast({
          title: "Не удалось удалить",
          description: body?.error ?? "Попробуйте ещё раз",
          variant: "destructive",
        });
        return;
      }
      const skipped = body?.skipped ?? [];
      toast({
        title: `Удалено файлов: ${body?.deleted ?? 0}`,
        description: skipped.length > 0 ? skipped.map((item) => `${item.name} (${item.reason})`).join(", ") : undefined,
      });
      setPosterDeleteTarget(null);
      reloadPosters();
    } catch {
      toast({ title: "Сервер недоступен — попробуйте ещё раз", variant: "destructive" });
    } finally {
      setPosterDeleting(false);
    }
  };

  // Варианты цели перехода для выпадающих списков редактора
  const productLinkOptions = useMemo<LinkTargetOption[]>(
    () =>
      products.map((product) => ({
        value: String(product.id),
        label: product.name,
        hint: `${
          categories.find((item) => item.slug === product.category?.slug)?.name ?? "Товар"
        } · ${formatPrice(product.price)}`,
      })),
    [products, categories],
  );
  const categoryLinkOptions = useMemo<LinkTargetOption[]>(
    () =>
      categories.map((category) => ({
        value: category.slug,
        label: category.name,
        hint: `${category.count} ${pluralize(category.count, "товар", "товара", "товаров")}`,
      })),
    [categories],
  );
  const collectionLinkOptions = useMemo<LinkTargetOption[]>(
    () =>
      collections.map((collection) => ({
        value: collection.slug,
        label: collection.name,
        hint: `${collection.count} ${pluralize(collection.count, "товар", "товара", "товаров")}`,
      })),
    [collections],
  );

  // ---------- Работа со списком баннеров ----------

  const selected = banners.find((banner) => banner.id === selectedId) ?? banners[0] ?? null;
  const selectedIndex = selected ? banners.findIndex((banner) => banner.id === selected.id) : -1;
  const posterUploading = posterUpload !== null;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Цель перехода выбранного баннера + варианты выпадающего списка для неё
  const selectedLink = selected ? normalizeBannerLink(selected.link) : null;
  // Сырой тип из редактора: «Товар» остаётся выбранным, пока не выбран сам товар
  const selectedLinkType = selected ? rawBannerLinkType(selected.link) : null;
  const linkOptions =
    selectedLinkType === "product"
      ? productLinkOptions
      : selectedLinkType === "category"
        ? categoryLinkOptions
        : selectedLinkType === "collection"
          ? collectionLinkOptions
          : ([] as LinkTargetOption[]);
  const linkValue =
    selectedLinkType === "product"
      ? selectedLink?.productId != null
        ? String(selectedLink.productId)
        : null
      : (selectedLink?.categorySlug ?? selectedLink?.collectionSlug ?? null);

  const patchBanner = (id: string, patch: Partial<HeroBanner>) => {
    setBanners((list) =>
      list.map((banner) => (banner.id === id ? { ...banner, ...patch } : banner))
    );
  };

  const patchSelected = (patch: Partial<HeroBanner>) => {
    if (selected) patchBanner(selected.id, patch);
  };

  /** Анимация постера: одно из фиксированных значений (none / zoom / pan) */
  const patchAnimate = (value: string) => {
    patchSelected({ animate: value } as Partial<HeroBanner>);
  };

  /** Тип перехода выбранного баннера; «none» — сброс к без перехода */
  const patchLinkType = (type: BannerLinkType) => {
    patchSelected({
      link: type === "none" ? { ...DEFAULT_BANNER_LINK } : { type },
    });
  };

  /** Цель перехода выбранного баннера (id товара как строка или слаг цели) */
  const patchLinkTarget = (value: string) => {
    if (!selected) return;
    const type = rawBannerLinkType(selected.link);
    if (type === "product") {
      patchSelected({ link: { type, productId: Number(value) } });
    } else if (type === "category") {
      patchSelected({ link: { type, categorySlug: value } });
    } else if (type === "collection") {
      patchSelected({ link: { type, collectionSlug: value } });
    }
  };

  const addBanner = () => {
    if (banners.length >= MAX_HERO_BANNERS) {
      toast({
        title: "Больше нельзя",
        description: `В слайдере максимум ${MAX_HERO_BANNERS} баннеров`,
      });
      return;
    }
    const image = posterLibrary.length > 0 ? posterLibrary[banners.length % posterLibrary.length].url : DEFAULT_HERO_IMAGE;
    const banner: HeroBanner = {
      ...DEFAULT_BANNER_STYLE,
      id: newBannerId(),
      image,
      kicker: "",
      title: "Новый баннер",
      subtitle: "",
      ctaText: "Смотреть каталог",
      link: { ...DEFAULT_BANNER_LINK },
    };
    setBanners((list) => [...list, banner]);
    setSelectedId(banner.id);
    setPosterLibraryOpen(false);
  };

  const duplicateBanner = (id: string) => {
    const source = banners.find((banner) => banner.id === id);
    if (!source) return;
    if (banners.length >= MAX_HERO_BANNERS) {
      toast({
        title: "Больше нельзя",
        description: `В слайдере максимум ${MAX_HERO_BANNERS} баннеров`,
      });
      return;
    }
    const copy: HeroBanner = {
      ...source,
      id: newBannerId(),
      title: `${source.title} (копия)`.slice(0, 140),
      link: normalizeBannerLink(source.link),
    };
    const at = banners.findIndex((banner) => banner.id === source.id);
    setBanners((list) => [...list.slice(0, at + 1), copy, ...list.slice(at + 1)]);
    setSelectedId(copy.id);
  };

  const removeBanner = (id: string) => {
    if (banners.length <= 1) {
      toast({
        title: "Нужен хотя бы один баннер",
        description: "Слайдер не может быть пустым",
      });
      return;
    }
    const at = banners.findIndex((banner) => banner.id === id);
    const next = banners.filter((banner) => banner.id !== id);
    setBanners(next);
    if (selectedId === id) {
      const fallback = next[Math.max(0, at - 1)] ?? next[0];
      if (fallback) setSelectedId(fallback.id);
    }
  };

  // Перемещение баннеров drag & drop'ом — единый интерфейс с разделом «Бренды».
  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setBanners((list) => {
      const from = list.findIndex((banner) => banner.id === active.id);
      const to = list.findIndex((banner) => banner.id === over.id);
      return from === -1 || to === -1 ? list : arrayMove(list, from, to);
    });
  };

  const selectBanner = (id: string) => {
    setSelectedId(id);
    setPosterLibraryOpen(false);
  };

  // ---------- Загрузка постера выбранного баннера ----------

  const uploadPoster = (file: File) => {
    if (!selected || posterUploading) return;
    const targetId = selected.id;
    if (!ACCEPTED_MIME.includes(file.type)) {
      toast({
        title: "Файл не подойдёт",
        description: "Поддерживаются PNG, JPEG, WebP, AVIF и GIF",
      });
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      toast({
        title: "Файл больше 8 МБ",
        description: "Уменьшите размер постера перед загрузкой",
      });
      return;
    }

    // Оптимистичное превью на время загрузки
    const blobUrl = URL.createObjectURL(file);
    setPosterUpload({ bannerId: targetId, preview: blobUrl });

    const body = new FormData();
    body.append("file", file);
    fetch("/api/upload/hero", { method: "POST", body })
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
        if (!res.ok || !data?.url) {
          throw new Error(data?.error ?? "Сервер недоступен");
        }
        return data.url;
      })
      .then((url) => {
        patchBanner(targetId, { image: url });
        setPosterLibrary((prev) =>
          prev.some((poster) => poster.url === url)
            ? prev
            : [{ url, addedAt: new Date().toISOString(), usedBy: null }, ...prev],
        );
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      })
      .catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : "Попробуйте ещё раз";
        toast({
          title: "Постер не загрузился",
          description: `${file.name || "Файл"} — ${reason}`,
          variant: "destructive",
        });
        URL.revokeObjectURL(blobUrl);
      })
      .finally(() => {
        setPosterUpload(null);
      });
  };

  const openFileDialog = () => fileInputRef.current?.click();

  const posterDropHandlers = {
    onDragEnter: (event: DragEvent) => {
      if (!event.dataTransfer?.types?.includes("Files")) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragActive(true);
    },
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer?.types?.includes("Files")) return;
      event.preventDefault();
    },
    onDragLeave: () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragActive(false);
    },
    onDrop: (event: DragEvent) => {
      const file = event.dataTransfer?.files?.[0];
      if (!file) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDragActive(false);
      uploadPoster(file);
    },
  };

  const previewSrc =
    posterUpload && selected && posterUpload.bannerId === selected.id
      ? posterUpload.preview
      : (selected?.image ?? DEFAULT_HERO_IMAGE);

  // ---------- Сохранение баннеров ----------

  const saveBanners = async () => {
    if (posterUploading) {
      toast({ title: "Дождитесь загрузки постера" });
      return;
    }
    if (banners.length === 0) {
      toast({ title: "Нужен хотя бы один баннер" });
      return;
    }
    for (const [index, banner] of banners.entries()) {
      if (!banner.image.trim()) {
        setSelectedId(banner.id);
        toast({
          title: "Нужен постер",
          description: `Баннер №${index + 1}: выберите постер`,
        });
        return;
      }
      const link = normalizeBannerLink(banner.link);
      // Тип выбран, но цель не заполнена: не сохраняем молча как «никуда».
      if (rawBannerLinkType(banner.link) !== "none" && link.type === "none") {
        setSelectedId(banner.id);
        toast({
          title: "Цель перехода не выбрана",
          description: `Баннер №${index + 1}: выберите товар, категорию или коллекцию`,
        });
        return;
      }
      if (link.type !== "none") {
        // Цель выбрана — она должна реально существовать (сервер тоже проверяет)
        const exists =
          (link.type === "product" &&
            products.some((product) => product.id === link.productId)) ||
          (link.type === "category" &&
            categories.some((category) => category.slug === link.categorySlug)) ||
          (link.type === "collection" &&
            collections.some((collection) => collection.slug === link.collectionSlug));
        if (!exists) {
          setSelectedId(banner.id);
          toast({
            title: `Цель перехода не выбрана`,
            description: `Баннер №${index + 1}: выберите ${LINK_TYPE_LABELS[link.type].toLowerCase()} или поставьте тип «Никуда»`,
          });
          return;
        }
      }
    }

    setSavingBanners(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          banners: {
            items: banners.map((banner) => ({
              id: banner.id,
              image: banner.image.trim() || DEFAULT_HERO_IMAGE,
              kicker: banner.kicker.trim(),
              // Старые текстовые поля в UI не редактируются, но сохраняются
              // для совместимости хранилища (API пропускает баннеры без title).
              title: banner.title.trim() || "Баннер",
              subtitle: banner.subtitle.trim(),
              ctaText: banner.ctaText.trim() || "Смотреть каталог",
              textVertical: banner.textVertical ?? "center",
              textAlign: banner.textAlign ?? "left",
              textScale: banner.textScale ?? "normal",
              textTone: banner.textTone ?? "light",
              buttonPlacement: banner.buttonPlacement ?? "under",
              animate: banner.animate ?? "none",
              link: normalizeBannerLink(banner.link),
            })),
            visible: 1,
            interval: heroInterval,
          },
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "");
      }
      const data = (await res.json()) as SiteSettings;
      const saved = normalizeHeroBanners(data);
      setBanners(saved.items);
      setHeroInterval(saved.interval);
      setSelectedId((current) =>
        saved.items.some((banner) => banner.id === current)
          ? current
          : (saved.items[0]?.id ?? DEFAULT_HERO_BANNERS.items[0].id)
      );
      toast({
        title: "Баннеры обновлены",
        description: "Слайдер на главной странице уже использует новые настройки",
      });
      onSaved();
    } catch (error) {
      toast({
        title: "Не удалось сохранить баннеры",
        description:
          error instanceof Error && error.message ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setSavingBanners(false);
    }
  };

  return (
    <section
      aria-label="Редактор баннеров"
      className="rounded-xl border border-gray-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Megaphone className="size-4 text-[#CC0000]" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-gray-900">Баннеры главной страницы</h2>
          </div>
          <p className="mt-1 text-xs text-gray-500">
            Добавляйте баннеры, загружайте постеры с уже вшитым текстом и задавайте скорость смены
          </p>
        </div>
        <span className="ml-auto shrink-0 rounded-full bg-[#F7F7F7] px-3 py-1 text-xs font-semibold text-gray-500">
          {banners.length} из {MAX_HERO_BANNERS}
        </span>
      </div>

      {/* Скорость смены баннеров */}
      <div className="mt-4 rounded-xl bg-[#F7F7F7] p-4">
        <div className="flex items-center gap-2">
          <Clock className="size-4 text-[#CC0000]" aria-hidden="true" />
          <p className="text-sm font-bold text-gray-900">Скорость смены</p>
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-xs font-bold text-[#CC0000] ring-1 ring-gray-200">
            <Gauge className="size-3" aria-hidden="true" />
            {heroInterval} с
          </span>
        </div>
        <Slider
          className="mt-3.5"
          value={[heroInterval]}
          min={HERO_INTERVAL_MIN}
          max={HERO_INTERVAL_MAX}
          step={1}
          onValueChange={(values) => setHeroInterval(values[0] ?? heroInterval)}
          aria-label="Скорость смены баннеров в секундах"
        />
        <div className="mt-1.5 flex justify-between text-[11px] text-gray-500">
          <span>быстрее · {HERO_INTERVAL_MIN} с</span>
          <span>медленнее · {HERO_INTERVAL_MAX} с</span>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-gray-500">
          На экране всегда один баннер. Автопрокрутка работает, если баннеров больше одного.
        </p>
      </div>

      <div className="mt-5 grid items-start gap-5 xl:grid-cols-2">
        {/* Слева: список и редактор выбранного баннера */}
        <div className="min-w-0 space-y-4">
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Images className="size-4 text-gray-500" aria-hidden="true" />
                <Label>Список баннеров</Label>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addBanner}
                disabled={banners.length >= MAX_HERO_BANNERS}
                className="h-8 rounded-full border-gray-300 px-3 text-xs"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Добавить баннер
              </Button>
            </div>

                        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={banners.map((banner) => banner.id)} strategy={verticalListSortingStrategy}>
                <ul className="thin-scrollbar mt-2 max-h-[300px] space-y-2 overflow-y-auto pr-1">
                  {banners.map((banner, index) => (
                    <SortableBannerRow
                      key={banner.id}
                      banner={banner}
                      index={index}
                      active={banner.id === selected?.id}
                      canDuplicate={banners.length < MAX_HERO_BANNERS}
                      canRemove={banners.length > 1}
                      onSelect={() => selectBanner(banner.id)}
                      onDuplicate={() => duplicateBanner(banner.id)}
                      onRemove={() => removeBanner(banner.id)}
                      linkNote={linkRowNote(banner, { products, categories, collections })}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
            <p className="mt-2 text-xs text-gray-400">
              Порядок меняется перетаскиванием ручки ⋮⋮; первый баннер показывается первым.
            </p>
          </div>

          {selected && (
            <div className="rounded-xl border border-gray-200 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-gray-900">
                  Баннер {selectedIndex + 1}
                </p>
                <span className="text-[11px] text-gray-400">
                  {previewSrc === DEFAULT_HERO_IMAGE ? "стандартный постер" : "свой постер"}
                </span>
              </div>

              {/* Постер: превью + загрузка */}
              <div className="mt-2.5">
                <Label>Постер баннера</Label>
                <div
                  {...posterDropHandlers}
                  className={cn(
                    "relative mt-1.5 select-none overflow-hidden rounded-xl ring-1 transition-shadow",
                    dragActive ? "ring-2 ring-[#CC0000]" : "ring-gray-200",
                  )}
                  aria-label="Постер выбранного баннера — перетащите сюда файл, чтобы загрузить"
                >
                  <img
                    key={previewSrc}
                    src={previewSrc}
                    alt={`Постер баннера «${selected.title}»`}
                    draggable={false}
                    className={cn(
                      "pointer-events-none block w-full",
                      posterUploading && "opacity-60",
                    )}
                  />
                  <div
                    className="absolute inset-0 bg-gradient-to-t from-black/45 to-transparent"
                    aria-hidden="true"
                  />
                  <span className="absolute bottom-2 left-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                    {selectedIndex + 1} / {banners.length}
                  </span>

                  {posterUploading && (
                    <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-white/60 text-xs font-semibold text-gray-700">
                      <Loader2 className="size-6 animate-spin text-[#CC0000]" aria-hidden="true" />
                      Загружаем постер…
                    </span>
                  )}
                  {dragActive && (
                    <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#FCE8E8]/85 text-sm font-bold text-[#CC0000]">
                      <UploadCloud className="size-7" aria-hidden="true" />
                      Отпустите — загрузим постер
                    </span>
                  )}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={openFileDialog}
                    disabled={posterUploading}
                    className="rounded-full border-gray-300"
                  >
                    <ImagePlus className="size-4" aria-hidden="true" />
                    Загрузить с компьютера
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => patchSelected({ image: DEFAULT_HERO_IMAGE })}
                    disabled={posterUploading || selected.image === DEFAULT_HERO_IMAGE}
                    className="rounded-full border-gray-300"
                  >
                    <RotateCcw className="size-4" aria-hidden="true" />
                    Стандартный постер
                  </Button>
                  <input
                    ref={fileInputRef}
                    id="hero-poster-file-input"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) uploadPoster(file);
                      event.target.value = "";
                    }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-gray-400">
                  Перетащите файл прямо на превью · широкий постер 2:1 (например, 1440×720) · PNG,
                  JPEG, WebP, AVIF, GIF · до 8 МБ · весь текст зашивайте в картинку —
                  поверх постера ничего не добавляется
                </p>

                {/* Надпись на баннере: две строки + кнопка + положение */}
                <div className="mt-3 space-y-2.5 border-t border-gray-100 pt-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400">
                    Надпись на баннере
                  </p>
                  <div>
                    <Label>Заголовок (крупная строка)</Label>
                    <Textarea
                      value={selected.title}
                      onChange={(event) => patchSelected({ title: event.target.value })}
                      maxLength={140}
                      rows={2}
                      placeholder={"FULL GRID.\nFRESH BOX."}
                      className="mt-1 resize-none"
                    />
                    <p className="mt-1 text-[11px] text-gray-400">
                      Enter — перенос строки (можно вручную разбить заголовок)
                    </p>
                  </div>
                  <div>
                    <Label>Подпись (мелкая строка)</Label>
                    <Input
                      value={selected.subtitle}
                      onChange={(event) => patchSelected({ subtitle: event.target.value })}
                      maxLength={220}
                      placeholder="Hot Wheels 2026 Formula 1 Season Display Set"
                      className="mt-1"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Надпись на кнопке</Label>
                      <Select
                        value={selected.ctaText.trim() || "__none"}
                        onValueChange={(value) =>
                          patchSelected({ ctaText: value === "__none" ? "" : value })
                        }
                      >
                        <SelectTrigger className="mt-1">
                          <SelectValue placeholder="Без кнопки" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none">Без кнопки</SelectItem>
                          <SelectItem value="Купить">Купить</SelectItem>
                          <SelectItem value="Предзаказ">Предзаказ</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>Положение текста</Label>
                      <div className="mt-1 flex overflow-hidden rounded-lg border border-gray-200">
                        <button
                          type="button"
                          onClick={() => patchSelected({ textAlign: "left" })}
                          aria-pressed={selected.textAlign !== "right"}
                          className={cn(
                            "flex-1 px-2 py-1.5 text-xs font-semibold transition-colors",
                            selected.textAlign !== "right"
                              ? "bg-gray-900 text-white"
                              : "text-gray-500 hover:text-gray-900",
                          )}
                        >
                          Слева
                        </button>
                        <button
                          type="button"
                          onClick={() => patchSelected({ textAlign: "right" })}
                          aria-pressed={selected.textAlign === "right"}
                          className={cn(
                            "flex-1 px-2 py-1.5 text-xs font-semibold transition-colors",
                            selected.textAlign === "right"
                              ? "bg-gray-900 text-white"
                              : "text-gray-500 hover:text-gray-900",
                          )}
                        >
                          Справа
                        </button>
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] leading-snug text-gray-400">
                    Кнопка появляется, только если выбрана надпись. Клик по баннеру и по
                    кнопке ведут на одну цель (см. «Переход» выше).
                  </p>
                </div>
              </div>

              {/* Библиотека постеров магазина */}
                            {/* Библиотека постеров: общая модалка (как диспетчер фото товара) */}
              <div className="mt-2">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-start rounded-lg px-2 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                  onClick={() => setPosterLibraryOpen(true)}
                >
                  <ImagePlus className="size-4 text-gray-400" aria-hidden="true" />
                  Библиотека постеров
                  <span className="ml-auto text-xs font-normal text-gray-400">
                    {posterLibraryItems.length} шт · свободных {freePosterCount}
                  </span>
                </Button>
              </div>

              <LibraryModal
                open={posterLibraryOpen}
                onOpenChange={setPosterLibraryOpen}
                title="Библиотека постеров"
                items={posterLibraryItems}
                addedUrls={assignedPosterUrls}
                onAdd={(url) => patchSelected({ image: url })}
                onDelete={(names) => setPosterDeleteTarget(names)}
                deleting={posterDeleting}
                tileAspect="aspect-[2/1]"
                emptyAllText="Загруженных постеров нет — выберите стандартный или загрузите свой."
                emptyFreeText="Свободных постеров нет — все используются баннерами."
              />

              <AlertDialog
                open={posterDeleteTarget !== null}
                onOpenChange={(open) => {
                  if (!open) setPosterDeleteTarget(null);
                }}
              >
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Удалить постеры из библиотеки?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Будут удалены {posterDeleteTarget?.length ?? 0} постер(ов), не
                      используемые ни одним баннером. Отменить нельзя — файл
                      можно будет вернуть только повторной загрузкой.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Отмена</AlertDialogCancel>
                    <AlertDialogAction
                      className="bg-red-600 hover:bg-red-700"
                      disabled={posterDeleting}
                      onClick={() => {
                        const names = posterDeleteTarget;
                        setPosterDeleteTarget(null);
                        if (names && names.length > 0) void deletePosterImages(names);
                      }}
                    >
                      {posterDeleting ? "Удаляем…" : "Удалить"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>

              {/* Анимация постера: камера движется, статичный кадр — нет.
                  GIF/WEBP-постеры двигаются сами */}
              <div className="mt-3 rounded-xl border border-gray-200 bg-[#F7F7F7] p-3.5">
                <p className="text-sm font-bold text-gray-900">Анимация постера</p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {ANIMATE_OPTIONS.map((option) => {
                    const current = selected.animate === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => patchAnimate(option.value)}
                        aria-pressed={current}
                        aria-label={`Анимация постера: ${option.label}`}
                        className={cn(
                          "rounded-full px-3 py-1 text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40",
                          current
                            ? "bg-[#CC0000] text-white shadow-sm"
                            : "bg-white text-gray-700 ring-1 ring-gray-200 hover:ring-gray-400",
                        )}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2.5 text-[11px] leading-relaxed text-gray-500">
                  Анимация двигает камеру на статичном постере, пока баннер на экране;
                  загруженный GIF или WEBP двигается сам и не требует этой настройки.
                  Весь текст вшивайте непосредственно в картинку постера — на витрине
                  текст отдельным слоем не рендерится.
                </p>
              </div>

              {/* Переход по клику: цель своя у каждого баннера */}
              <div className="mt-3 rounded-xl border border-gray-200 bg-[#F7F7F7] p-3.5">
                <div className="flex items-center gap-2">
                  <Link2 className="size-4 text-[#CC0000]" aria-hidden="true" />
                  <p className="text-sm font-bold text-gray-900">Переход по клику на постер</p>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {LINK_TYPE_OPTIONS.map((option) => {
                    const current = selectedLinkType === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => patchLinkType(option.value)}
                        aria-pressed={current}
                        aria-label={`Переход по клику: ${option.label}`}
                        className={cn(
                          "rounded-full px-3 py-1 text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40",
                          current
                            ? "bg-[#CC0000] text-white shadow-sm"
                            : "bg-white text-gray-700 ring-1 ring-gray-200 hover:ring-gray-400",
                        )}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
                {selectedLinkType === null || selectedLinkType === "none" ? (
                  <p className="mt-2.5 text-[11px] leading-relaxed text-gray-500">
                    Весь постер кликабелен — на витрине клик ведёт к каталогу товаров.
                  </p>
                ) : linkOptions.length === 0 ? (
                  <p className="mt-2.5 rounded-lg bg-white px-3 py-2 text-xs text-gray-500 ring-1 ring-gray-200">
                    {selectedLinkType === "collection"
                      ? "Коллекций пока нет — создайте их во вкладке «Коллекции»"
                      : "Пока нечего выбрать — добавьте объекты в магазине"}
                  </p>
                ) : (
                  <div className="mt-2.5">
                    <Label>
                      {selectedLinkType === "product"
                        ? "Конкретная кукла (товар)"
                        : selectedLinkType === "category"
                          ? "Категория каталога"
                          : "Коллекция магазина"}
                    </Label>
                    <div className="mt-1.5">
                      <LinkTargetCombobox
                        value={linkValue}
                        items={linkOptions}
                        placeholder={
                          selectedLinkType === "product"
                            ? "Выберите товар"
                            : selectedLinkType === "category"
                              ? "Выберите категорию"
                              : "Выберите коллекцию"
                        }
                        onSelect={patchLinkTarget}
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-gray-500">
                      Клик по любому месту постера откроет выбранную страницу на витрине.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Справа: живое превью как на витрине */}
        <div className="min-w-0">
          <div className="rounded-xl border border-gray-200 bg-[#F7F7F7] p-3.5 xl:sticky xl:top-24">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2">
                <Eye className="size-4 text-[#CC0000]" aria-hidden="true" />
                <p className="text-sm font-bold text-gray-900">Живое превью</p>
              </div>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                как на витрине
              </span>
              <div className="ml-auto flex rounded-full bg-white p-0.5 ring-1 ring-gray-200">
                <button
                  type="button"
                  onClick={() => setPreviewDevice("desktop")}
                  aria-pressed={previewDevice === "desktop"}
                  className={cn(
                    "flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors",
                    previewDevice === "desktop"
                      ? "bg-gray-900 text-white"
                      : "text-gray-500 hover:text-gray-900",
                  )}
                >
                  <Monitor className="size-3.5" aria-hidden="true" />
                  Компьютер
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice("mobile")}
                  aria-pressed={previewDevice === "mobile"}
                  className={cn(
                    "flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors",
                    previewDevice === "mobile"
                      ? "bg-gray-900 text-white"
                      : "text-gray-500 hover:text-gray-900",
                  )}
                >
                  <Smartphone className="size-3.5" aria-hidden="true" />
                  Телефон
                </button>
              </div>
            </div>

            <p className="mt-1 text-[11px] text-gray-500">
              {banners.length === 1
                ? "Один баннер · автопрокрутка выключена"
                : `${banners.length} баннера · смена каждые ${heroInterval} с`}
            </p>

            <div
              className={cn(
                "mt-3",
                previewDevice === "mobile" && "mx-auto w-full max-w-[390px]",
              )}
            >
              <div
                className={cn(
                  previewDevice === "mobile" &&
                    "rounded-[2rem] border-[6px] border-gray-900 bg-white p-2 shadow-xl",
                )}
              >
                <HeroBannerCarousel
                  banners={banners}
                  interval={heroInterval}
                  preview
                  onShopNow={() =>
                    toast({
                      title: "Это превью",
                      description: "На витрине клик ведёт на цель, настроенную для этого баннера",
                    })
                  }
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-3.5">
              <p className="max-w-[220px] text-[11px] leading-relaxed text-gray-500">
                Изменения появятся на витрине после сохранения
              </p>
              <Button
                type="button"
                disabled={savingBanners || posterUploading}
                onClick={() => void saveBanners()}
                className="rounded-full bg-[#CC0000] px-5 text-white hover:bg-[#A80000]"
              >
                {savingBanners ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="size-4" aria-hidden="true" />
                )}
                Сохранить баннеры
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Выпадающий список с поиском (cmdk в поповере) для цели перехода */
function LinkTargetCombobox({
  value,
  items,
  placeholder,
  onSelect,
}: {
  value: string | null;
  items: LinkTargetOption[];
  placeholder: string;
  onSelect: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = value != null ? items.find((item) => item.value === value) : undefined;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between rounded-full border-gray-300 bg-white px-4 font-normal"
        >
          <span className="min-w-0 truncate">
            {current ? (
              current.label
            ) : (
              <span className="text-gray-400">{placeholder}</span>
            )}
          </span>
          <ChevronDown className="size-4 shrink-0 text-gray-400" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0">
        <Command>
          <CommandInput placeholder="Поиск…" />
          <CommandList>
            <CommandEmpty>Ничего не нашлось</CommandEmpty>
            {items.map((item) => {
              const active = current?.value === item.value;
              return (
                <CommandItem
                  key={item.value}
                  value={`${item.label} ${item.value}`}
                  onSelect={() => {
                    onSelect(item.value);
                    setOpen(false);
                  }}
                  className="gap-2"
                >
                  <Check
                    className={cn(
                      "size-4 shrink-0",
                      active ? "text-[#CC0000]" : "opacity-0",
                    )}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint && (
                    <span className="shrink-0 text-xs text-gray-400">{item.hint}</span>
                  )}
                </CommandItem>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Подпись цели перехода для строки списка: «· → <имя цели>» */
function linkRowNote(
  banner: HeroBanner,
  lists: {
    products: Product[];
    categories: CategoryWithCount[];
    collections: CollectionWithCount[];
  },
): string {
  const link = normalizeBannerLink(banner.link);
  switch (link.type) {
    case "product": {
      if (link.productId == null) return " · → товар не выбран";
      const product = lists.products.find((item) => item.id === link.productId);
      return ` · → ${product ? product.name : "товар не найден"}`;
    }
    case "category": {
      if (!link.categorySlug) return " · → категория не выбрана";
      const category = lists.categories.find((item) => item.slug === link.categorySlug);
      return ` · → ${category ? category.name : "категория не найдена"}`;
    }
    case "collection": {
      if (!link.collectionSlug) return " · → коллекция не выбрана";
      const collection = lists.collections.find((item) => item.slug === link.collectionSlug);
      return ` · → ${collection ? collection.name : "коллекция не найдена"}`;
    }
    default:
      return "";
  }
}

/** Строка списка баннеров: drag-ручка, превью, выбор, дублирование, удаление */
function SortableBannerRow({
  banner,
  index,
  active,
  canDuplicate,
  canRemove,
  onSelect,
  onDuplicate,
  onRemove,
  linkNote,
}: {
  banner: HeroBanner;
  index: number;
  active: boolean;
  canDuplicate: boolean;
  canRemove: boolean;
  onSelect: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  linkNote: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: banner.id,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex items-center gap-2 rounded-lg border p-2 transition-all",
        active
          ? "border-[#CC0000] bg-[#FCE8E8]/40 ring-1 ring-[#CC0000]"
          : "border-gray-200 bg-white hover:border-gray-300",
        isDragging && "relative z-10 bg-white shadow-lg",
      )}
    >
      <button
        type="button"
        className="cursor-grab touch-none rounded-sm p-1 text-gray-400 transition-colors hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30 active:cursor-grabbing"
        aria-label={`Переместить баннер «${banner.title}»`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-5" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onSelect}
        aria-pressed={active}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40"
      >
        <span className="relative h-11 w-[70px] shrink-0 overflow-hidden rounded-md bg-gray-100">
          {/* Локальные пути и blob — без оптимизации Next */}
          <img
            src={banner.image || DEFAULT_HERO_IMAGE}
            alt=""
            className="size-full object-cover"
            loading="lazy"
          />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-gray-900">
            {banner.title.trim() || "Без заголовка"}
          </span>
          <span className="mt-0.5 block text-[11px] text-gray-500">
            Баннер {index + 1}
            {index === 0 ? " · показывается первым" : ""}
            {linkNote}
          </span>
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onDuplicate}
          disabled={!canDuplicate}
          aria-label={`Дублировать баннер «${banner.title}»`}
          className="size-7 rounded-full text-gray-500 hover:bg-white hover:text-gray-900"
        >
          <Copy className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onRemove}
          disabled={!canRemove}
          aria-label={`Удалить баннер «${banner.title}»`}
          className="size-7 rounded-full text-[#CC0000] hover:bg-[#FCE8E8] hover:text-[#A80000]"
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}
