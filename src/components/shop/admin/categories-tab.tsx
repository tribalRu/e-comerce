"use client";

// Раздел «Категории» админ-панели:
//   • список категорий каталога: порядок стрелками вверх/вниз (PUT /api/categories
//     { order } — вся последовательность одним запросом), количество товаров;
//   • создание — диалог: название + адрес (slug; генерируется из названия
//     транслитерацией, можно поправить);
//   • редактирование — диалог: название и адрес (slug) категории;
//   • удаление — только пустых категорий (с подтверждением; сервер тоже
//     отклонит категорию с товарами).
// После любого изменения родитель перечитывает категории и товары (в строках
// товаров вложены названия категорий).

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  GripVertical,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  Tags,
  Trash2,
  UploadCloud,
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
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { pluralize } from "../utils";
import { categoryTileImage } from "../category-images";
import type { CategoryWithCount } from "../types";
import { LibraryModal, type LibraryImage } from "./library-modal";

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

interface CategoriesTabProps {
  categories: CategoryWithCount[] | null;
  /** перечитать категории и товары в панели */
  onChanged: () => void;
}

export function CategoriesTab({ categories, onChanged }: CategoriesTabProps) {
  const { toast } = useToast();

  // Диалог создания/редактирования
  const [dialog, setDialog] = useState<null | {
    id: number | null;
    name: string;
    slug: string;
    /** Картинка плитки: /images/uploads/<файл> или "" */
    image: string;
    /** Показывать плитку на главной */
    showOnHome: boolean;
  }>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  // Удаление и переупорядочивание
  const [deleting, setDeleting] = useState<CategoryWithCount | null>(null);
  const [reordering, setReordering] = useState(false);

  // Библиотека картинок для плиток категорий + загрузка файла
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [library, setLibrary] = useState<LibraryImage[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // При закрытии диалога сбрасываем флаг «slug правили вручную»
  useEffect(() => {
    if (dialog === null) setSlugTouched(false);
  }, [dialog]);

  const list = categories ?? null;

  const reloadLibrary = () => {
    fetch("/api/images?meta=1")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { images: LibraryImage[] }) => setLibrary(data.images))
      .catch(() => {});
  };

  useEffect(() => {
    reloadLibrary();
  }, []);

  /** Загрузка картинки с компьютера в библиотеку uploads/ */
  const uploadCategoryImage = async (file: File) => {
    setUploadingImage(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !data?.url) throw new Error(data?.error ?? "не удалось загрузить");
      setDialog((prev) => (prev ? { ...prev, image: data.url as string } : prev));
      reloadLibrary();
    } catch (error) {
      toast({
        title: "Картинка не загрузилась",
        description: error instanceof Error ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setUploadingImage(false);
    }
  };

  /** Быстрый переключатель «на главной» прямо в строке списка */
  const toggleHome = async (category: CategoryWithCount) => {
    try {
      const res = await fetch(`/api/categories/${category.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showOnHome: category.showOnHome === false }),
      });
      if (!res.ok) throw new Error();
      onChanged();
    } catch {
      toast({ title: "Не удалось переключить", description: "Попробуйте ещё раз", variant: "destructive" });
    }
  };

  // ---------- Создание / редактирование ----------

  const openCreate = () =>
    setDialog({ id: null, name: "", slug: "", image: "", showOnHome: true });

  const openEdit = (category: CategoryWithCount) =>
    setDialog({
      id: category.id,
      name: category.name,
      slug: category.slug,
      image: category.image ?? "",
      showOnHome: category.showOnHome ?? true,
    });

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
      toast({ title: "Введите название", description: "Название видно на витрине и в фильтрах" });
      return;
    }
    const slug = dialog.slug.trim();
    if (dialog.id === null && slugTouched && !SLUG_PATTERN.test(slug)) {
      toast({
        title: "Проверьте адрес категории",
        description: "Только строчные латинские буквы, цифры и дефисы — например, kollektsionnye",
      });
      return;
    }

    setSaving(true);
    try {
      const isNew = dialog.id === null;
      const res = await fetch(isNew ? "/api/categories" : `/api/categories/${dialog.id}`, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(isNew
            ? { name, ...(slugTouched ? { slug } : {}) }
            : { name, ...(slug !== dialog.slug || slugTouched ? { slug } : {}) }),
          image: dialog.image,
          showOnHome: dialog.showOnHome,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "");
      }
      toast({
        title: isNew ? "Категория создана" : "Категория обновлена",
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

  const saveOrder = async (order: number[]) => {
    if (reordering) return;

    setReordering(true);
    try {
      const res = await fetch("/api/categories", {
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

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = list?.map((category) => category.id) ?? [];
    const from = ids.indexOf(Number(active.id));
    const to = ids.indexOf(Number(over.id));
    if (from === -1 || to === -1) return;
    const order = [...ids];
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    void saveOrder(order);
  };

  // ---------- Удаление ----------

  const confirmDelete = async () => {
    const category = deleting;
    if (!category) return;
    setDeleting(null);
    try {
      const res = await fetch(`/api/categories/${category.id}`, { method: "DELETE" });
      if (res.ok) {
        toast({ title: "Категория удалена", description: category.name });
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

  const dialogSlugHint = useMemo(() => {
    if (!dialog) return "";
    return "Адрес виден в фильтрах витрины; генерируется из названия автоматически";
  }, [dialog]);

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-extrabold text-gray-900">Категории каталога</h2>
          <p className="mt-0.5 text-xs text-gray-500">
            Название, адрес и порядок — как их видит покупатель на витрине
          </p>
        </div>
        <Button
          type="button"
          onClick={openCreate}
          className="ml-auto h-10 rounded-full bg-[#CC0000] px-4 text-white hover:bg-[#A80000]"
        >
          <Plus className="size-4" aria-hidden="true" />
          Добавить категорию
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
            <Tags className="size-10 text-gray-300" aria-hidden="true" />
            <p className="text-sm font-bold text-gray-900">Категорий пока нет</p>
            <p className="max-w-xs text-xs text-gray-500">
              Добавьте первую — она появится в фильтрах витрины и в карточках товаров
            </p>
          </div>
        ) : (
          <>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext
              items={(list ?? []).map((category) => String(category.id))}
              strategy={verticalListSortingStrategy}
            >
            <ul className="divide-y divide-gray-100">
              {list.map((category, index) => (
                <SortableRow key={category.id} id={category.id} disabled={reordering}>
                {({ attributes, listeners }) => (
                  <>
                  {/* Порядок: стрелки вверх/вниз */}
                                    {/* Перемещение: ручка drag & drop (как в «Брендах») */}
                  <button
                    type="button"
                    className="cursor-grab touch-none rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40 active:cursor-grabbing"
                    aria-label={`Переместить категорию «${category.name}»`}
                    {...attributes}
                    {...listeners}
                  >
                    <GripVertical className="size-4" aria-hidden="true" />
                  </button>

                  <span className="hidden w-8 shrink-0 text-center text-xs font-semibold tabular-nums text-gray-300 sm:block">
                    {index + 1}
                  </span>

                  {/* Картинка плитки (пусто — заглушка по slug) */}
                  <span className="relative size-10 shrink-0 overflow-hidden rounded-lg bg-gray-100 ring-1 ring-gray-200">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={category.image || categoryTileImage(category.slug)}
                      alt=""
                      className="size-full object-contain"
                      loading="lazy"
                    />
                  </span>

                  {/* Название + адрес */}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-gray-900">{category.name}</p>
                    <p className="mt-0.5 truncate font-mono text-xs text-gray-400">/{category.slug}</p>
                  </div>

                  {/* Счётчик товаров */}
                  <span
                    className={cn(
                      "inline-flex shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                      category.count === 0 ? "bg-gray-100 text-gray-400" : "bg-[#FCE8E8] text-[#CC0000]",
                    )}
                    title={category.count === 0 ? "Пустая категория" : ""}
                  >
                    {category.count}{" "}
                    {pluralize(category.count, "товар", "товара", "товаров").toLowerCase()}
                  </span>

                  {/* Показ плитки на главной (быстро, без диалога) */}
                  <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-gray-500">
                    <Switch
                      checked={category.showOnHome !== false}
                      onCheckedChange={() => void toggleHome(category)}
                      aria-label={`Показывать категорию «${category.name}» на главной`}
                    />
                    <span className="hidden sm:inline">на главной</span>
                  </label>

                  {/* Действия */}
                  <div className="flex shrink-0 justify-end gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => openEdit(category)}
                      aria-label={`Редактировать: ${category.name}`}
                      className="size-9 rounded-full text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        if (category.count > 0) {
                          toast({
                            title: "Категория не пустая",
                            description: `В «${category.name}» ${category.count} ${pluralize(
                              category.count,
                              "товар",
                              "товара",
                              "товаров",
                            ).toLowerCase()} — сначала перенесите или удалите их`,
                          });
                          return;
                        }
                        setDeleting(category);
                      }}
                      aria-label={
                        category.count > 0
                          ? `Категория «${category.name}» содержит товары — удаление недоступно`
                          : `Удалить: ${category.name}`
                      }
                      className={cn(
                        "size-9 rounded-full text-[#CC0000] hover:bg-[#FCE8E8] hover:text-[#A80000]",
                        category.count > 0 && "text-gray-300 hover:bg-transparent hover:text-gray-300",
                      )}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                
                  </>
                )}
              </SortableRow>
              ))}
            </ul>
            </SortableContext>
          </DndContext>

            <p className="mt-3 text-xs text-gray-400" aria-live="polite">
              {list.length}{" "}
              {pluralize(list.length, "категория", "категории", "категорий").toLowerCase()} ·
              перетаскивание меняет порядок на витрине · удалить можно только пустую
            </p>
          </>
        )}
      </div>

      {/* Диалог создания/редактирования категории */}
      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {dialog?.id === null || dialog === null ? "Новая категория" : "Редактирование категории"}
            </DialogTitle>
            <DialogDescription>
              Категория сразу появляется в фильтрах витрины и у товаров
            </DialogDescription>
          </DialogHeader>
          {dialog && (
            <div className="space-y-4">
              <div>
                <Label htmlFor="category-name">Название *</Label>
                <Input
                  id="category-name"
                  value={dialog.name}
                  maxLength={60}
                  onChange={(e) => setDialogName(e.target.value)}
                  placeholder="Например, Наборы для творчества"
                  className="mt-1.5"
                  autoFocus
                />
              </div>
              <div>
                <Label htmlFor="category-slug">Адрес (slug)</Label>
                <Input
                  id="category-slug"
                  value={dialog.slug}
                  maxLength={60}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setDialog((prev) => (prev ? { ...prev, slug: e.target.value } : prev));
                  }}
                  placeholder="nabory-dlya-tvorchestva"
                  className="mt-1.5 font-mono text-sm"
                  aria-describedby="category-slug-hint"
                />
                <p id="category-slug-hint" className="mt-1 text-xs text-gray-400">
                  {dialogSlugHint}
                </p>
              </div>

              <div>
                <Label>Картинка плитки</Label>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <span className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-gray-100 ring-1 ring-gray-200">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={dialog.image || categoryTileImage(dialog.slug || "placeholder")}
                      alt=""
                      className="size-full object-contain"
                    />
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-full border-gray-300"
                    onClick={() => setLibraryOpen(true)}
                  >
                    <ImagePlus className="size-3.5" aria-hidden="true" />
                    Из библиотеки
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-full border-gray-300"
                    disabled={uploadingImage}
                    onClick={() => fileRef.current?.click()}
                  >
                    {uploadingImage ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <UploadCloud className="size-3.5" aria-hidden="true" />
                    )}
                    Загрузить
                  </Button>
                  {dialog.image && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setDialog((prev) => (prev ? { ...prev, image: "" } : prev))}
                    >
                      Убрать
                    </Button>
                  )}
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadCategoryImage(file);
                    event.target.value = "";
                  }}
                />
                <p className="mt-1 text-xs text-gray-400">
                  Пусто — на витрине стандартная картинка по slug.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Switch
                  id="category-show-home"
                  checked={dialog.showOnHome}
                  onCheckedChange={(value) =>
                    setDialog((prev) => (prev ? { ...prev, showOnHome: value } : prev))
                  }
                />
                <Label htmlFor="category-show-home" className="cursor-pointer">
                  Отобразить на главной
                </Label>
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

      {/* Подтверждение удаления пустой категории */}
      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить категорию?</AlertDialogTitle>
            <AlertDialogDescription>
              «{deleting?.name}» исчезнет с витрины. Категория пустая, поэтому товары не
              затронутся. Действие необратимо.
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

      <LibraryModal
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        title="Картинка категории"
        items={library}
        addedUrls={new Set(dialog?.image ? [dialog.image] : [])}
        onAdd={(url) => {
          setDialog((prev) => (prev ? { ...prev, image: url } : prev));
          setLibraryOpen(false);
        }}
        emptyAllText="Библиотека пуста — загрузите картинку с компьютера."
      />
    </div>
  );
}

/** Строка категории с drag & drop: ручка перемещения приходит из дочернего рендера. */
function SortableRow({
  id,
  disabled,
  children,
}: {
  id: number;
  disabled: boolean;
  children: (handle: {
    attributes: ReturnType<typeof useSortable>["attributes"];
    listeners: ReturnType<typeof useSortable>["listeners"];
    isDragging: boolean;
  }) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: String(id),
    disabled,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex items-center gap-2 py-3 sm:gap-3",
        isDragging && "relative z-10 bg-white shadow-lg",
      )}
    >
      {children({ attributes, listeners, isDragging })}
    </li>
  );
}
