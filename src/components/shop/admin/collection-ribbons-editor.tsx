"use client";

// Редактор лент коллекций на главной (вкладка «Коллекции»).
// Механика как у «Брендов»: добавить ленту, выбрать коллекцию, картинку
// (библиотека постеров или загрузка с компьютера), скрыть с главной,
// удалить, менять порядок перетаскиванием. Сохранение — PUT /api/settings
// { collectionRibbons: { items } }; порядок массива = порядок лент.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GripVertical, ImagePlus, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  MAX_COLLECTION_RIBBONS,
  normalizeCollectionRibbons,
  type CollectionRibbonItem,
  type CollectionWithCount,
  type SiteSettings,
} from "../types";
import { LibraryModal, type LibraryImage } from "./library-modal";

export function CollectionRibbonsEditor({
  collections,
  settings,
  onSaved,
}: {
  collections: CollectionWithCount[] | null;
  settings: SiteSettings | null;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [items, setItems] = useState<CollectionRibbonItem[]>(() =>
    normalizeCollectionRibbons(settings),
  );
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [posters, setPosters] = useState<LibraryImage[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  /** Сортировка списка лент: по алфавиту или новые выше */
  const [sortMode, setSortMode] = useState<"alpha" | "newest">("newest");
  /** Лента, для которой выбираем картинку */
  const [imageTargetId, setImageTargetId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef<string | null>(null);


  // Свежие настройки подтягиваются только пока есть несохранённые правки
  useEffect(() => {
    if (!dirty) setItems(normalizeCollectionRibbons(settings));
  }, [settings, dirty]);

  const reloadPosters = useCallback(() => {
    fetch("/api/images?dir=hero&meta=1")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { images: LibraryImage[] }) => setPosters(data.images))
      .catch(() => {});
  }, []);

  useEffect(() => {
    reloadPosters();
  }, [reloadPosters]);

  const patch = (id: string, value: Partial<CollectionRibbonItem>) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...value } : item)));
    setDirty(true);
  };

  const addRibbon = () => {
    if (items.length >= MAX_COLLECTION_RIBBONS) {
      toast({ title: "Больше нельзя", description: `Максимум ${MAX_COLLECTION_RIBBONS} лент` });
      return;
    }
    const used = new Set(items.map((item) => item.collectionSlug));
    const free = (collections ?? []).find((collection) => !used.has(collection.slug));
    if (!free) {
      toast({ title: "Нет свободных коллекций", description: "Все коллекции уже показаны в лентах" });
      return;
    }
    const firstPoster = posters[0]?.url;
    if (!firstPoster) {
      toast({ title: "Нет картинки", description: "Сначала загрузите постер баннера или выберите из библиотеки" });
      return;
    }
    // Уникальное имя: по умолчанию имя коллекции, при совпадении - суффикс.
    const takenNames = new Set(items.map((item) => item.name.toLowerCase()));
    let name = free.name;
    let suffix = 2;
    while (takenNames.has(name.toLowerCase())) {
      name = `${free.name} (${suffix})`;
      suffix += 1;
    }
    setItems((current) => [
      ...current,
      {
        id: `ribbon-${Date.now().toString(36)}`,
        name,
        createdAt: new Date().toISOString(),
        collectionSlug: free.slug,
        image: firstPoster,
        hidden: false,
      },
    ]);
    setDirty(true);
  };

  const removeRibbon = (id: string) => {
    setItems((current) => current.filter((item) => item.id !== id));
    setDirty(true);
  };


  const openFilePicker = (id: string) => {
    uploadTargetRef.current = id;
    fileRef.current?.click();
  };

  const uploadImage = async (file: File) => {
    const targetId = uploadTargetRef.current;
    if (!targetId) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/upload/hero", { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !data?.url) throw new Error(data?.error ?? "не удалось загрузить");
      patch(targetId, { image: data.url });
      reloadPosters();
    } catch (error) {
      toast({
        title: "Картинка не загрузилась",
        description: error instanceof Error ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ collectionRibbons: { items } }),
      });
      const data = (await res.json().catch(() => null)) as
        | (SiteSettings & { error?: string })
        | null;
      if (!res.ok) throw new Error(data?.error ?? "Не удалось сохранить");
      setDirty(false);
      toast({ title: "Ленты сохранены", description: "Изменения появятся на главной" });
      onSaved();
    } catch (error) {
      toast({
        title: "Не удалось сохранить ленты",
        description: error instanceof Error ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const collectionOptions = useMemo(() => collections ?? [], [collections]);
  const usedSlugs = useMemo(() => new Set(items.map((item) => item.collectionSlug)), [items]);

  return (
    <section aria-label="Ленты коллекций на главной" className="rounded-xl border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-gray-900">Ленты на главной</h2>
          <p className="mt-1 text-xs text-gray-500">
            Картинка коллекции слева, её товары справа. Порядок лент меняется перетаскиванием.
          </p>
        </div>
        <span className="ml-auto shrink-0 rounded-full bg-[#F7F7F7] px-3 py-1 text-xs font-semibold text-gray-500">
          {items.length} из {MAX_COLLECTION_RIBBONS}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addRibbon}
          disabled={items.length >= MAX_COLLECTION_RIBBONS}
          className="rounded-full border-gray-300"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Добавить ленту
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void uploadImage(file);
            event.target.value = "";
          }}
        />
        <Button
          type="button"
          size="sm"
          onClick={() => void save()}
          disabled={saving || !dirty}
          className="ml-auto rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
        >
          {saving ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="size-3.5" aria-hidden="true" />
          )}
          Сохранить ленты
        </Button>
      </div>

      {items.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-gray-300 px-4 py-6 text-center text-sm text-gray-500">
          Лент нет — добавьте коллекцию, и она появится на главной.
        </p>
      ) : (
        <>
        <div className="mt-3 flex items-center gap-2 text-xs text-gray-500">
          <span>Сортировка:</span>
          <select
            value={sortMode}
            onChange={(event) => setSortMode(event.target.value as "alpha" | "newest")}
            aria-label="Сортировка лент"
            className="rounded-md border border-gray-200 bg-white px-2 py-1"
          >
            <option value="newest">Новые выше</option>
            <option value="alpha">По алфавиту</option>
          </select>
        </div>
        <ul className="mt-3 space-y-2">
              {[...items]
                .sort((left, right) =>
                  sortMode === "alpha"
                    ? left.name.localeCompare(right.name, "ru")
                    : right.createdAt.localeCompare(left.createdAt),
                )
                .map((item, index) => (
                <RibbonRow
                  key={item.id}
                  item={item}
                  index={index}
                  collectionName={
                    collectionOptions.find((collection) => collection.slug === item.collectionSlug)?.name ??
                    item.collectionSlug
                  }
                  collectionOptions={collectionOptions}
                  usedSlugs={usedSlugs}
                  uploading={uploading}
                  onPatch={(value) => patch(item.id, value)}
                  onPickImage={() => {
                    setImageTargetId(item.id);
                    setLibraryOpen(true);
                  }}
                  onUpload={() => openFilePicker(item.id)}
                  onRemove={() => removeRibbon(item.id)}
                />
              ))}
            </ul>
        </>
      )}

      <LibraryModal
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        title="Картинка ленты"
        items={posters}
        addedUrls={new Set(items.map((item) => item.image))}
        onAdd={(url) => {
          if (imageTargetId) patch(imageTargetId, { image: url });
          setLibraryOpen(false);
        }}
        onDelete={async (names) => {
          const response = await fetch("/api/images", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ names }),
          });
          if (response.ok) reloadPosters();
        }}
        tileAspect="aspect-[2/1]"
        emptyAllText="Постеров нет — загрузите картинку с компьютера."
      />
    </section>
  );
}

/** Строка ленты: ручка порядка, картинка, коллекция, видимость, удаление */
function RibbonRow({
  item,
  index,
  collectionName,
  collectionOptions,
  usedSlugs,
  uploading,
  onPatch,
  onPickImage,
  onUpload,
  onRemove,
}: {
  item: CollectionRibbonItem;
  index: number;
  collectionName: string;
  collectionOptions: CollectionWithCount[];
  usedSlugs: Set<string>;
  uploading: boolean;
  onPatch: (value: Partial<CollectionRibbonItem>) => void;
  onPickImage: () => void;
  onUpload: () => void;
  onRemove: () => void;
}) {

  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 p-2",
        item.hidden && "opacity-60",
      )}
    >
      <span className="relative h-12 w-20 shrink-0 overflow-hidden rounded-md bg-gray-100">
        {item.image ? (
          <img src={item.image} alt="" className="size-full object-cover" draggable={false} />
        ) : (
          <span className="flex size-full items-center justify-center text-[10px] text-gray-400">нет фото</span>
        )}
      </span>

      <Input
        value={item.name}
        onChange={(event) => onPatch({ name: event.target.value })}
        maxLength={80}
        aria-label="Имя ленты"
        className="h-8 w-44 shrink-0"
      />

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Select
          value={item.collectionSlug}
          onValueChange={(value) => onPatch({ collectionSlug: value })}
        >
          <SelectTrigger className="h-8 w-full max-w-xs text-xs">
            <SelectValue placeholder="Выберите коллекцию" />
          </SelectTrigger>
          <SelectContent>
            {collectionOptions.map((collection) => (
              <SelectItem
                key={collection.id}
                value={collection.slug}
                disabled={usedSlugs.has(collection.slug) && collection.slug !== item.collectionSlug}
              >
                {collection.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[11px] text-gray-400">
          Лента {index + 1} · ведёт на страницу коллекции
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <Button type="button" variant="outline" size="sm" className="h-7 rounded-full px-2 text-xs" onClick={onPickImage}>
          <ImagePlus className="size-3" aria-hidden="true" />
          Из библиотеки
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 rounded-full px-2 text-xs"
          disabled={uploading}
          onClick={onUpload}
        >
          {uploading ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : null}
          Загрузить
        </Button>
        <Label className="flex items-center gap-1 text-[11px] text-gray-500">
          <Switch
            checked={!item.hidden}
            onCheckedChange={(value) => onPatch({ hidden: !value })}
            aria-label={`Показывать ленту ${collectionName} на главной`}
          />
          на главной
        </Label>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onRemove}
          aria-label={`Удалить ленту ${collectionName}`}
          className="size-7 rounded-full text-[#CC0000] hover:bg-[#FCE8E8] hover:text-[#A80000]"
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}
