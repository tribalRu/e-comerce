"use client";

// Раздел «Бренды» админ-панели — редактор полосы брендов под меню витрины.
//   • бренд — значение справочника «Линейка» (SpecOption, field=productLine):
//     вводить вручную нельзя, только выбрать из существующего списка;
//   • логотип — загрузка файла (POST /api/upload/brand); без логотипа полоса
//     показывает белую подпись имени;
//   • порядок — перетаскивание строк (dnd-kit, мышь и клавиатура);
//   • цель ссылки — по умолчанию фильтр каталога по линейке (?line=…);
//     можно переопределить на категорию или коллекцию.
// Сохранение — одна кнопка: PUT /api/settings { brandBar: { items } }.
// Пустой список — полоса на витрине не показывается.

import { useEffect, useRef, useState } from "react";
import { GripVertical, Loader2, Plus, Save, Trash2, UploadCloud } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  MAX_BRAND_BAR_ITEMS,
  normalizeBrandBar,
  type BrandBarItem,
  type BrandBarLinkType,
  type CategoryWithCount,
  type CollectionWithCount,
  type SiteSettings,
} from "../types";

/** Допустимые MIME-типы загрузки (контракт POST /api/upload/brand) */
const ACCEPTED_MIME = ["image/png", "image/jpeg", "image/webp", "image/avif", "image/gif"];

/** Уникальный id нового бренда без зависимости от crypto.randomUUID */
function newBrandId(): string {
  return `brand-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

interface BrandsTabProps {
  settings: SiteSettings | null;
  /** перечитать настройки после успешного сохранения */
  onSaved: () => void;
  categories: CategoryWithCount[];
  collections: CollectionWithCount[];
}

/** Подписи типов ссылок (те же значения, что валидирует /api/settings) */
const LINK_TYPE_OPTIONS: { value: BrandBarLinkType; label: string }[] = [
  { value: "line", label: "Фильтр по линейке" },
  { value: "category", label: "Категория" },
  { value: "collection", label: "Коллекция" },
];

export function BrandsTab({ settings, onSaved, categories, collections }: BrandsTabProps) {
  const { toast } = useToast();
  const [items, setItems] = useState<BrandBarItem[]>(() => normalizeBrandBar(settings));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  /** id бренда, у которого идёт загрузка логотипа */
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  /** Значения справочника «Линейка» (SpecOption, field=productLine) */
  const [lineOptions, setLineOptions] = useState<string[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Ресинк из настроек, пока редактор не «грязный» (после сохранения — тоже)
  useEffect(() => {
    if (!dirty) setItems(normalizeBrandBar(settings));
  }, [settings, dirty]);

  // Справочник «Линейка»: админ-данные, читаем при открытии вкладки
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/spec-options", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("bad response"))))
      .then((data: { items: { field: string; value: string }[] }) => {
        const lines = Array.from(
          new Set(data.items.filter((row) => row.field === "productLine").map((row) => row.value)),
        );
        setLineOptions(lines);
      })
      .catch(() => setLineOptions([]));
    return () => controller.abort();
  }, []);

  const patchItem = (id: string, patch: Partial<BrandBarItem>) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
    setDirty(true);
  };

  const addBrand = (name: string) => {
    if (items.length >= MAX_BRAND_BAR_ITEMS) return;
    setItems((current) => [
      ...current,
      { id: newBrandId(), name, logo: "", link: { type: "line", line: name }, hidden: false },
    ]);
    setDirty(true);
  };

  const removeItem = (id: string) => {
    setItems((current) => current.filter((item) => item.id !== id));
    setDirty(true);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setItems((current) => {
      const from = current.findIndex((item) => item.id === active.id);
      const to = current.findIndex((item) => item.id === over.id);
      return from === -1 || to === -1 ? current : arrayMove(current, from, to);
    });
    setDirty(true);
  };

  // Загрузка логотипа для конкретного бренда (input file → POST /api/upload/brand)
  const openFilePicker = (id: string) => {
    uploadTargetRef.current = id;
    fileRef.current?.click();
  };

  const uploadLogo = async (file: File) => {
    const targetId = uploadTargetRef.current;
    if (!targetId) return;
    if (!ACCEPTED_MIME.includes(file.type)) {
      toast({ title: "Не картинка", description: "Поддерживаются PNG, JPEG, WebP, AVIF и GIF" });
      return;
    }
    setUploadingId(targetId);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch("/api/upload/brand", { method: "POST", body: form });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "");
      }
      const { url } = (await res.json()) as { url: string };
      patchItem(targetId, { logo: url });
    } catch (error) {
      toast({
        title: "Не удалось загрузить логотип",
        description: error instanceof Error && error.message ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setUploadingId(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const saveBrands = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brandBar: { items } }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "");
      }
      setDirty(false);
      toast({ title: "Полоса брендов обновлена", description: "Изменения уже видны на витрине" });
      onSaved();
    } catch (error) {
      toast({
        title: "Не удалось сохранить полосу брендов",
        description: error instanceof Error && error.message ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const availableLines = (lineOptions ?? []).filter(
    (line) => !items.some((item) => item.name === line),
  );

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold tracking-tight text-gray-900">Полоса брендов</h2>
          <p className="mt-0.5 text-sm text-gray-500">
            Красная полоса под меню витрины. Названия — из справочника «Линейка»; логотипы
            на полосе перекрашиваются в белый.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPTED_MIME.join(",")}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void uploadLogo(file);
              event.target.value = "";
            }}
          />
          <AddBrandPopover
            options={lineOptions === null ? [] : availableLines}
            loading={lineOptions === null}
            disabled={items.length >= MAX_BRAND_BAR_ITEMS}
            onSelect={addBrand}
          />
          <Button
            type="button"
            onClick={() => void saveBrands()}
            disabled={!dirty || saving || uploadingId !== null}
            className="rounded-full bg-[#CC0000] font-bold text-white hover:bg-[#A80000]"
          >
            {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}
            Сохранить
          </Button>
        </div>
      </div>

      {lineOptions !== null && lineOptions.length === 0 && items.length === 0 && (
        <p className="mt-4 rounded-lg bg-[#FDF4F4] px-4 py-3 text-sm text-gray-700">
          В справочнике «Линейка» пока нет значений — добавьте их во вкладке
          «Справочник» (характеристика «Линейка»), тогда здесь можно будет выбрать бренды.
        </p>
      )}

      {items.length > 0 && (
        <div className="mt-4">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={items.map((item) => item.id)} strategy={verticalListSortingStrategy}>
              <ul>
                {items.map((item) => (
                  <SortableBrandRow
                    key={item.id}
                    item={item}
                    categories={categories}
                    collections={collections}
                    uploading={uploadingId === item.id}
                    onPatch={(patch) => patchItem(item.id, patch)}
                    onPickLogo={() => openFilePicker(item.id)}
                    onRemove={() => removeItem(item.id)}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
          <p className="mt-2 text-xs text-gray-400">
            Порядок на витрине — как в этом списке; меняется перетаскиванием за рукоятку.
          </p>
        </div>
      )}

      {items.length === 0 && (
        <p className="mt-4 rounded-lg border border-dashed border-gray-300 px-4 py-6 text-center text-sm text-gray-500">
          Полоса пуста — на витрине она не показывается. Нажмите «Добавить бренд»,
          чтобы выбрать значение из справочника «Линейка».
        </p>
      )}
    </div>
  );
}

/** Выбор значения «Линейки» из справочника (cmdk с поиском — как цели ссылок у баннеров) */
function AddBrandPopover({
  options,
  loading,
  disabled,
  onSelect,
}: {
  options: string[];
  loading: boolean;
  disabled: boolean;
  onSelect: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={loading || disabled}
          aria-expanded={open}
          className="rounded-full font-semibold"
        >
          {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
          Добавить бренд
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0">
        <Command>
          <CommandInput placeholder="Поиск:" />
          <CommandList>
            <CommandEmpty>Все значения «Линейки» уже добавлены</CommandEmpty>
            {options.map((line) => (
              <CommandItem
                key={line}
                value={line}
                onSelect={() => {
                  onSelect(line);
                  setOpen(false);
                }}
              >
                {line}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Строка бренда: drag-ручка, превью, логотип, цель ссылки, удаление */
function SortableBrandRow({
  item,
  categories,
  collections,
  uploading,
  onPatch,
  onPickLogo,
  onRemove,
}: {
  item: BrandBarItem;
  categories: CategoryWithCount[];
  collections: CollectionWithCount[];
  uploading: boolean;
  onPatch: (patch: Partial<BrandBarItem>) => void;
  onPickLogo: () => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });

  // Тип можно выбрать до цели: Select цели появляется сразу, а slug
  // заполняется следующим выбором (иначе меню «не переключалось»).
  const patchLink = (type: BrandBarLinkType, slug?: string) => {
    if (type === "line") {
      onPatch({ link: { type: "line", line: item.name } });
    } else if (type === "category") {
      onPatch({ link: { type: "category", categorySlug: slug ?? "" } });
    } else {
      onPatch({ link: { type: "collection", collectionSlug: slug ?? "" } });
    }
  };

  const currentTarget =
    item.link.type === "category"
      ? item.link.categorySlug
      : item.link.type === "collection"
        ? item.link.collectionSlug
        : "";

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-lg py-3",
        item.hidden && "opacity-50",
        isDragging ? "relative z-10 bg-white shadow-lg" : "",
      )}
    >
      <button
        type="button"
        className="cursor-grab touch-none rounded-sm p-1 text-gray-400 transition-colors hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30 active:cursor-grabbing"
        aria-label={`Переместить бренд ${item.name}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-5" aria-hidden="true" />
      </button>

      <span className="flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#F7F7F7] ring-1 ring-gray-200">
        {item.logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.logo} alt="" draggable={false} className="max-h-8 max-w-14 object-contain" />
        ) : (
          <span className="px-1 text-[10px] font-bold text-gray-400">нет лого</span>
        )}
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-gray-900">{item.name}</p>
        <p className="text-xs text-gray-400">
          {uploading
            ? "Загрузка логотипа…"
            : item.hidden
              ? "Скрыт с витрины"
              : item.link.type === "line"
                ? "Ведёт: фильтр по линейке"
                : item.link.type === "category"
                  ? `Ведёт: категория «${categories.find((c) => c.slug === item.link.categorySlug)?.name ?? item.link.categorySlug ?? "не выбрана"}»`
                  : `Ведёт: коллекция «${collections.find((c) => c.slug === item.link.collectionSlug)?.name ?? item.link.collectionSlug ?? "не выбрана"}»`}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <Switch
          checked={!item.hidden}
          onCheckedChange={(checked) => onPatch({ hidden: !checked })}
          aria-label={`Показывать бренд ${item.name} на витрине`}
        />
        <span className="text-xs text-gray-400">на витрине</span>
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={uploading}
        onClick={onPickLogo}
        className="rounded-full font-semibold"
      >
        {uploading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <UploadCloud className="size-4" aria-hidden="true" />}
        Логотип
      </Button>

      <Select
        value={item.link.type}
        onValueChange={(value) => patchLink(value as BrandBarLinkType)}
      >
        <SelectTrigger className="h-9 w-[190px] rounded-full text-sm" aria-label={`Куда ведёт бренд ${item.name}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {LINK_TYPE_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {item.link.type !== "line" && (
        <Select
          value={currentTarget}
          onValueChange={(slug) => patchLink(item.link.type, slug)}
        >
          <SelectTrigger className="h-9 w-[200px] rounded-full text-sm" aria-label={`Цель бренда ${item.name}`}>
            <SelectValue placeholder="Выберите цель" />
          </SelectTrigger>
          <SelectContent>
            {(item.link.type === "category" ? categories : collections).map((entry) => (
              <SelectItem key={entry.slug} value={entry.slug}>
                {entry.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      <button
        type="button"
        onClick={onRemove}
        className="rounded-full p-2 text-gray-400 transition-colors hover:bg-[#FCE8E8] hover:text-[#CC0000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
        aria-label={`Убрать бренд ${item.name} из полосы`}
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </button>
    </li>
  );
}
