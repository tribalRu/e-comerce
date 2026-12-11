"use client";

// Раздел «Коллекции» админ-панели — предустановленный фильтр витрины:
//   • список коллекций (именованные серии/тематики кукол): порядок стрелками
//     вверх/вниз (PUT /api/collections { order } — вся последовательность одним
//     запросом), счётчик товаров;
//   • создание — диалог: название + адрес (slug; генерируется из названия
//     транслитерацией, можно поправить);
//   • редактирование — диалог: название и адрес (slug) коллекции;
//   • назначение товаров — диалог «Товары»: поиск по каталогу и чек-лист;
//     один и тот же товар может входить в несколько коллекций. Сохранение —
//     PUT /api/products/<id> { collectionIds } только для изменённых товаров;
//   • удаление — разрешено всегда: товары остаются на витрине, метка
//     коллекции просто снимается (связи ProductCollection каскадно).
// После любого изменения родитель перечитывает коллекции и товары.

import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Layers,
  Loader2,
  PackageSearch,
  Pencil,
  Plus,
  Search,
  Tags,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { pluralize } from "../utils";
import type { CollectionWithCount, Product, SiteSettings } from "../types";
import { CollectionRibbonsEditor } from "./collection-ribbons-editor";

/** Русско-латинская транслитерация для генерации адреса (как на сервере) */
const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh",
  щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

/** Адрес (slug) из названия: транслитерация RU→EN, только a-z0-9 и дефисы */
function slugifyClient(name: string): string {
  return name
    .toLowerCase()
    .split("")
    .map((char) => (TRANSLIT[char] !== undefined ? TRANSLIT[char] : char))
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

interface CollectionsTabProps {
  collections: CollectionWithCount[] | null;
  /** перечитать коллекции и товары в панели */
  onChanged: () => void;
  /** настройки сайта (ленты коллекций на главной) */
  settings: SiteSettings | null;
  /** перечитать настройки после сохранения лент */
  onSaved: () => void;
}

export function CollectionsTab({ collections, onChanged, settings, onSaved }: CollectionsTabProps) {
  const { toast } = useToast();

  // Диалог создания/редактирования
  const [dialog, setDialog] = useState<null | { id: number | null; name: string; slug: string }>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  // Удаление и переупорядочивание
  const [deleting, setDeleting] = useState<CollectionWithCount | null>(null);
  const [reordering, setReordering] = useState(false);

  // Диалог назначения товаров: набор id текущей коллекции (черновик)
  const [assign, setAssign] = useState<{ collection: CollectionWithCount; ids: Set<number> } | null>(null);
  const [catalog, setCatalog] = useState<Product[] | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState("");
  const [savingAssign, setSavingAssign] = useState(false);

  const list = collections ?? null;

  // ---------- Создание / редактирование ----------

  const openCreate = () => {
    setDialog({ id: null, name: "", slug: "" });
    // Флаг «slug правили вручную» сбрасывается при каждом открытии диалога
    setSlugTouched(false);
  };

  const openEdit = (collection: CollectionWithCount) => {
    setDialog({ id: collection.id, name: collection.name, slug: collection.slug });
    setSlugTouched(false);
  };

  const setDialogName = (value: string) => {
    setDialog((prev) => {
      if (!prev) return prev;
      // slug перегенерируется из названия, пока его не правили вручную
      const slug = slugTouched ? prev.slug : slugifyClient(value);
      return { ...prev, name: value, slug };
    });
  };

  const submitDialog = async () => {
    if (!dialog) return;
    const name = dialog.name.trim();
    if (!name) {
      toast({ title: "Введите название", description: "Название видно в фильтрах витрины" });
      return;
    }
    const slug = dialog.slug.trim();
    if (dialog.id === null && slugTouched && !SLUG_PATTERN.test(slug)) {
      toast({
        title: "Проверьте адрес коллекции",
        description: "Только строчные латинские буквы, цифры и дефисы — например, zimyayaya-skazka",
      });
      return;
    }

    setSaving(true);
    try {
      const isNew = dialog.id === null;
      const res = await fetch(isNew ? "/api/collections" : `/api/collections/${dialog.id}`, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isNew
            ? { name, ...(slugTouched ? { slug } : {}) }
            : { name, ...(slugTouched ? { slug } : {}) },
        ),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "");
      }
      toast({
        title: isNew ? "Коллекция создана" : "Коллекция обновлена",
        description: name,
      });
      setDialog(null);
      onChanged();
    } catch (error) {
      toast({
        title: "Не удалось сохранить",
        description:
          error instanceof Error && error.message ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  // ---------- Порядок (стрелки) ----------

  const move = async (index: number, direction: -1 | 1) => {
    if (!list || reordering) return;
    const target = index + direction;
    if (target < 0 || target >= list.length) return;

    // Новая последовательность id — целиком одним запросом
    const order = [...list.map((collection) => collection.id)];
    [order[index], order[target]] = [order[target], order[index]];

    setReordering(true);
    try {
      const res = await fetch("/api/collections", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "");
      }
      onChanged();
    } catch (error) {
      toast({
        title: "Не удалось изменить порядок",
        description:
          error instanceof Error && error.message ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setReordering(false);
    }
  };

  // ---------- Удаление ----------

  const confirmDelete = async () => {
    const collection = deleting;
    if (!collection) return;
    setDeleting(null);
    try {
      const res = await fetch(`/api/collections/${collection.id}`, { method: "DELETE" });
      if (res.ok) {
        toast({ title: "Коллекция удалена", description: collection.name });
        onChanged();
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

  // ---------- Назначение товаров ----------

  const openAssign = async (collection: CollectionWithCount) => {
    setAssign({ collection, ids: new Set() });
    setCatalogQuery("");
    // Рабочий набор id начинается с текущего состава коллекции
    const source = catalog ?? (await fetchCatalog());
    const ids = new Set(
      source
        .filter((product) =>
          (product.collections ?? []).some((item) => item.id === collection.id),
        )
        .map((product) => product.id),
    );
    setAssign({ collection, ids });
  };

  async function fetchCatalog(): Promise<Product[]> {
    setCatalogLoading(true);
    try {
      // includeDrafts=1 — в коллекцию можно включить и черновик
      const res = await fetch("/api/products?sort=new&includeDrafts=1");
      const data = res.ok ? ((await res.json()) as Product[]) : [];
      setCatalog(data);
      return data;
    } catch {
      setCatalog([]);
      return [];
    } finally {
      setCatalogLoading(false);
    }
  }

  /** Переключить принадлежность товара к открытой коллекции */
  const toggleAssign = (productId: number) => {
    setAssign((prev) => {
      if (!prev) return prev;
      const ids = new Set(prev.ids);
      if (ids.has(productId)) {
        ids.delete(productId);
      } else {
        ids.add(productId);
      }
      return { ...prev, ids };
    });
  };

  /** Сохранить: PUT только для товаров, чей состав изменился */
  const submitAssign = async () => {
    const target = assign;
    if (!target || savingAssign) return;

    const changed = (catalog ?? []).filter((product) => {
      const before = (product.collections ?? []).some((item) => item.id === target.collection.id);
      return before !== target.ids.has(product.id);
    });
    if (changed.length === 0) {
      setAssign(null);
      return;
    }

    setSavingAssign(true);
    try {
      for (const product of changed) {
        // collectionIds — полный набор коллекций товара (семантика замены):
        // тот же как сейчас, минус открытая коллекция при снятии
        const ids = (product.collections ?? [])
          .filter((item) => item.id !== target.collection.id)
          .map((item) => item.id);
        if (target.ids.has(product.id)) {
          ids.push(target.collection.id);
        }
        const res = await fetch(`/api/products/${product.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ collectionIds: ids }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(data?.error ?? product.name);
        }
      }
      toast({
        title: "Состав коллекции обновлён",
        description: `${target.collection.name}: изменено ${changed.length} ${pluralize(
          changed.length,
          "товар",
          "товара",
          "товаров",
        )}`,
      });
      setAssign(null);
      onChanged();
    } catch (error) {
      toast({
        title: "Не удалось сохранить состав",
        description:
          error instanceof Error && error.message ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setSavingAssign(false);
    }
  };

  const dialogSlugHint = useMemo(() => {
    if (!dialog) return "";
    return "Адрес нужен для ссылок на коллекцию; генерируется из названия автоматически";
  }, [dialog]);

  // Отфильтрованный каталог для чек-листа назначения
  const filteredCatalog = useMemo(() => {
    if (catalog === null) return null;
    const query = catalogQuery.trim().toLowerCase();
    if (!query) return catalog;
    return catalog.filter(
      (product) =>
        product.name.toLowerCase().includes(query) ||
        product.brand.toLowerCase().includes(query) ||
        product.category.name.toLowerCase().includes(query),
    );
  }, [catalog, catalogQuery]);

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-extrabold text-gray-900">Коллекции товаров</h2>
          <p className="mt-0.5 text-xs text-gray-500">
            Именованные серии и тематики — предустановленный фильтр каталога витрины
          </p>
        </div>
        <Button
          type="button"
          onClick={openCreate}
          className="ml-auto h-10 rounded-full bg-[#CC0000] px-4 text-white hover:bg-[#A80000]"
        >
          <Plus className="size-4" aria-hidden="true" />
          Добавить коллекцию
        </Button>
      </div>

      <div className="mt-4">
        {list === null ? (
          <div className="space-y-2.5">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-gray-300 py-12 text-center">
            <Layers className="size-10 text-gray-300" aria-hidden="true" />
            <p className="text-sm font-bold text-gray-900">Коллекций пока нет</p>
            <p className="max-w-xs text-xs text-gray-500">
              Создайте первую и назначьте в неё товары — на витрине появится фильтр
              «Коллекция»
            </p>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-gray-100">
              {list.map((collection, index) => (
                <li key={collection.id} className="flex items-center gap-2 py-3 sm:gap-3">
                  {/* Порядок: стрелки вверх/вниз */}
                  <div className="flex flex-col">
                    <button
                      type="button"
                      onClick={() => void move(index, -1)}
                      disabled={index === 0 || reordering}
                      aria-label={`Переместить «${collection.name}» выше`}
                      className="rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40"
                    >
                      <ChevronUp className="size-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void move(index, 1)}
                      disabled={index === list.length - 1 || reordering}
                      aria-label={`Переместить «${collection.name}» ниже`}
                      className="rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40"
                    >
                      <ChevronDown className="size-4" aria-hidden="true" />
                    </button>
                  </div>

                  <span className="hidden w-8 shrink-0 text-center text-xs font-semibold tabular-nums text-gray-300 sm:block">
                    {index + 1}
                  </span>

                  {/* Название + адрес */}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-gray-900">
                      {collection.name}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-xs text-gray-400">
                      /{collection.slug}
                    </p>
                  </div>

                  {/* Счётчик товаров */}
                  <span
                    className={cn(
                      "inline-flex shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                      collection.count === 0
                        ? "bg-gray-100 text-gray-400"
                        : "bg-[#FCE8E8] text-[#CC0000]",
                    )}
                  >
                    {collection.count}{" "}
                    {pluralize(collection.count, "товар", "товара", "товаров").toLowerCase()}
                  </span>

                  {/* Действия */}
                  <div className="flex shrink-0 justify-end gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void openAssign(collection)}
                      aria-label={`Товары коллекции: ${collection.name}`}
                      className="h-9 rounded-full px-3 text-sm font-semibold text-gray-700 hover:bg-gray-100 hover:text-gray-900"
                    >
                      <Tags className="size-4" aria-hidden="true" />
                      Товары
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => openEdit(collection)}
                      aria-label={`Редактировать: ${collection.name}`}
                      className="size-9 rounded-full text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setDeleting(collection)}
                      aria-label={`Удалить: ${collection.name}`}
                      className="size-9 rounded-full text-[#CC0000] hover:bg-[#FCE8E8] hover:text-[#A80000]"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>

            <p className="mt-3 text-xs text-gray-400" aria-live="polite">
              {list.length}{" "}
              {pluralize(list.length, "коллекция", "коллекции", "коллекций").toLowerCase()} ·
              стрелки меняют порядок · один товар может входить в несколько коллекций
            </p>
          </>
        )}
      </div>

      {/* Диалог создания/редактирования коллекции */}
      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {dialog?.id === null || dialog === null ? "Новая коллекция" : "Редактирование коллекции"}
            </DialogTitle>
            <DialogDescription>
              Коллекция — серия/тематика; на витрине появляется фильтр «Коллекция»
            </DialogDescription>
          </DialogHeader>
          {dialog && (
            <div className="space-y-4">
              <div>
                <Label htmlFor="collection-name">Название *</Label>
                <Input
                  id="collection-name"
                  value={dialog.name}
                  maxLength={60}
                  onChange={(e) => setDialogName(e.target.value)}
                  placeholder="Например, Зимняя сказка"
                  className="mt-1.5"
                  autoFocus
                />
              </div>
              <div>
                <Label htmlFor="collection-slug">Адрес (slug)</Label>
                <Input
                  id="collection-slug"
                  value={dialog.slug}
                  maxLength={60}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setDialog((prev) => (prev ? { ...prev, slug: e.target.value } : prev));
                  }}
                  placeholder="zimyayaya-skazka"
                  className="mt-1.5 font-mono text-sm"
                  aria-describedby="collection-slug-hint"
                />
                <p id="collection-slug-hint" className="mt-1 text-xs text-gray-400">
                  {dialogSlugHint}
                </p>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialog(null)}
              className="rounded-full border-gray-300"
            >
              Отмена
            </Button>
            <Button
              type="button"
              disabled={saving}
              onClick={() => void submitDialog()}
              className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {dialog?.id === null || dialog === null ? "Создать" : "Сохранить"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Диалог назначения товаров в коллекцию */}
      <Dialog open={assign !== null} onOpenChange={(open) => !open && setAssign(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Товары коллекции</DialogTitle>
            <DialogDescription>
              «{assign?.collection.name}»: отметьте товары каталога; товар может входить
              в несколько коллекций
            </DialogDescription>
          </DialogHeader>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400"
              aria-hidden="true"
            />
            <label htmlFor="collection-assign-search" className="sr-only">
              Поиск товаров
            </label>
            <Input
              id="collection-assign-search"
              value={catalogQuery}
              onChange={(e) => setCatalogQuery(e.target.value)}
              placeholder="Поиск по названию, бренду или категории"
              className="h-10 rounded-full bg-[#F7F7F7] pl-9 text-sm"
            />
          </div>

          <div className="thin-scrollbar max-h-[45vh] min-h-32 overflow-y-auto rounded-lg border border-gray-200">
            {catalogLoading || filteredCatalog === null ? (
              <div className="space-y-2 p-3">
                {Array.from({ length: 5 }, (_, index) => (
                  <Skeleton key={index} className="h-12 w-full rounded-lg" />
                ))}
              </div>
            ) : filteredCatalog.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <PackageSearch className="size-9 text-gray-300" aria-hidden="true" />
                <p className="text-sm font-bold text-gray-900">Не нашлось</p>
                <p className="max-w-xs text-xs text-gray-500">Попробуйте изменить запрос</p>
              </div>
            ) : (
              <ul className="divide-y divide-gray-100">
                {filteredCatalog.map((product) => (
                  <li key={product.id}>
                    <button
                      type="button"
                      onClick={() => toggleAssign(product.id)}
                      aria-pressed={assign?.ids.has(product.id) ?? false}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#CC0000]/40"
                    >
                      <span className="relative size-11 shrink-0 overflow-hidden rounded-lg bg-[#F7F7F7] ring-1 ring-gray-200/70">
                        <Image
                          src={product.image}
                          alt=""
                          fill
                          sizes="44px"
                          unoptimized
                          className="object-contain"
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-gray-900">
                          {product.name}
                        </span>
                        <span className="block truncate text-xs text-gray-500">
                          {product.category.name}
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          "flex size-5 shrink-0 items-center justify-center rounded-md border",
                          assign?.ids.has(product.id)
                            ? "border-[#CC0000] bg-[#CC0000] text-white"
                            : "border-gray-300 bg-white",
                        )}
                      >
                        {assign?.ids.has(product.id) && (
                          <svg viewBox="0 0 16 16" fill="none" className="size-3.5">
                            <path
                              d="M3 8.5 6.5 12 13 4.5"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setAssign(null)}
              className="rounded-full border-gray-300"
            >
              Отмена
            </Button>
            <Button
              type="button"
              disabled={savingAssign}
              onClick={() => void submitAssign()}
              className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              {savingAssign && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CollectionRibbonsEditor collections={collections} settings={settings} onSaved={onSaved} />

      {/* Подтверждение удаления коллекции */}
      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить коллекцию?</AlertDialogTitle>
            <AlertDialogDescription>
              «{deleting?.name}» исчезнет из фильтров витрины. Товары останутся в каталоге,
              метка коллекции просто снимется. Действие необратимо.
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
