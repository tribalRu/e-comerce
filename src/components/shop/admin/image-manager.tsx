"use client";

// Менеджер фотографий товара для страницы редактирования (CMS):
//   • загрузка с компьютера — кнопкой «Выбрать файлы» (диалог) и перетаскиванием
//     файлов на зону (drag-and-drop с подсветкой активной зоны);
//   • во время загрузки — локальное превью (blob:) со спиннером, файлы грузятся
//     параллельно через POST /api/upload;
//   • порядок фотографий меняется перетаскиванием плиток (dnd-kit, мышь и клавиатура);
//   • главная фотография (показывается на карточке товара) назначается «звёздочкой»;
//   • удаление — крестиком; если удалена главная — главной становится первая;
//   • «Добавить из библиотеки» — выбор из уже загруженных фото магазина (/api/images).
//
// Состояние списка живёт в родителе (странице редактора): сюда передаётся
// setImages (обёртка, помечающая форму «грязной»). Инвариант: ровно одна
// isMain=true, пока список не пуст.

import { useCallback, useMemo, useRef, useState } from "react";
import {
  Check,
  GripVertical,
  ImagePlus,
  Loader2,
  Sparkles,
  Star,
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
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

/** Максимум фотографий у товара (валидация сервера — 12) */
const MAX_IMAGES = 12;

/** Максимальный размер файла (валидация сервера — 8 МБ) */
const MAX_FILE_SIZE = 8 * 1024 * 1024;

/** Допустимые MIME-типы загрузки (контракт POST /api/upload) */
const ACCEPTED_MIME = ["image/png", "image/jpeg", "image/webp", "image/avif", "image/gif"];

/** Одна фотография в списке менеджера */
export interface ManagedImage {
  /** Стабильный ключ для dnd-kit и обновления записи при загрузке */
  key: string;
  /** Серверный путь ("/images/...") после загрузки; null — загрузка в полёте */
  url: string | null;
  /** Превью: blob: во время загрузки или путь на сервере */
  preview: string;
  isMain: boolean;
}

/** Запись библиотеки фото (GET /api/images?meta=1) */
export interface LibraryImage {
  url: string;
  /** Дата файла (mtime) в ISO — для сортировки «новые сверху» */
  addedAt: string;
  /** Кто использует файл; null — сирота (ни один товар/баннер не ссылается) */
  usedBy: string | null;
}

/** Уникальный ключ без зависимости от crypto.randomUUID (не secure context) */
export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface ImageManagerProps {
  images: ManagedImage[];
  /** Сеттер родителя (в т.ч. функциональные обновления) — помечает форму изменённой */
  setImages: (action: React.SetStateAction<ManagedImage[]>) => void;
  /** Библиотека фото магазина (GET /api/images?meta=1) */
  library: LibraryImage[];
  /** Перезагрузить библиотеку (после удаления файлов) */
  reloadLibrary: () => void;
}

export function ImageManager({ images, setImages, library, reloadLibrary }: ImageManagerProps) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const dragDepth = useRef(0);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState<"all" | "free">("all");
  const [libraryVisible, setLibraryVisible] = useState(48);
  const [libraryDeleting, setLibraryDeleting] = useState(false);
  /** Что собираемся удалить: имена файлов из uploads/ (для подтверждения) */
  const [libraryDeleteTarget, setLibraryDeleteTarget] = useState<string[] | null>(null);

  /** URL уже добавлены в текущую (несохранённую) форму */
  const addedUrls = useMemo(
    () => new Set(images.map((image) => image.url).filter((url): url is string => url !== null)),
    [images],
  );

  const sortedLibrary = useMemo(
    () => [...library].sort((left, right) => right.addedAt.localeCompare(left.addedAt)),
    [library],
  );
  const freeLibrary = useMemo(
    () => sortedLibrary.filter((image) => image.usedBy === null && !addedUrls.has(image.url)),
    [sortedLibrary, addedUrls],
  );
  const visibleLibrary = useMemo(() => {
    const list = libraryFilter === "free" ? freeLibrary : sortedLibrary;
    return list.slice(0, libraryVisible);
  }, [libraryFilter, freeLibrary, sortedLibrary, libraryVisible]);

  /** Относительное имя файла для DELETE /api/images: /images/uploads/x.webp → uploads/x.webp */
  const libraryFileName = (url: string): string | null => {
    const match = /^\/images\/(uploads\/[^/]+)$/.exec(url);
    return match ? match[1] : null;
  };

  const deleteLibraryImages = useCallback(
    async (names: string[]) => {
      setLibraryDeleting(true);
      try {
        const response = await fetch("/api/images", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ names }),
        });
        const body = (await response.json().catch(() => null)) as
          | { deleted?: number; skipped?: { name: string; reason: string }[] }
          | null;
        if (!response.ok) {
          toast({ title: "Не удалось удалить", description: "Попробуйте ещё раз", variant: "destructive" });
          return;
        }
        const skipped = body?.skipped ?? [];
        toast({
          title: `Удалено файлов: ${body?.deleted ?? 0}`,
          description:
            skipped.length > 0
              ? `Пропущены: ${skipped.map((item) => `${item.name} (${item.reason})`).join(", ")}`
              : undefined,
        });
        reloadLibrary();
      } catch {
        toast({ title: "Сервер недоступен — попробуйте ещё раз", variant: "destructive" });
      } finally {
        setLibraryDeleting(false);
      }
    },
    [reloadLibrary, toast],
  );

  // Датчики сортировки: мышь/палец (после смещения 6px — клики по кнопкам работают)
  // и клавиатура (Space — взять, стрелки — переместить, Space — положить)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const uploadingCount = images.filter((image) => image.url === null).length;
  const mainIndex = images.findIndex((image) => image.isMain);

  // ---------- Загрузка файлов с компьютера (диалог и перетаскивание) ----------

  const uploadFiles = (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const supported = files.filter((file) => ACCEPTED_MIME.includes(file.type));
    if (supported.length < files.length) {
      toast({
        title: "Некоторые файлы пропущены",
        description: "Поддерживаются PNG, JPEG, WebP, AVIF и GIF",
      });
    }

    const fitting = supported.filter((file) => file.size <= MAX_FILE_SIZE);
    if (fitting.length < supported.length) {
      toast({
        title: "Файлы больше 8 МБ пропущены",
        description: "Уменьшите размер фото перед загрузкой",
      });
    }

    const space = MAX_IMAGES - images.length;
    if (space <= 0) {
      toast({ title: "Лимит фотографий", description: `У товара может быть не больше ${MAX_IMAGES} фото` });
      return;
    }
    const accepted = fitting.slice(0, space);
    if (accepted.length < fitting.length) {
      toast({
        title: "Часть фото не добавлена",
        description: `Можно добавить ещё ${space} ${space === 1 ? "фотографию" : "фотографий"}`,
      });
    }
    if (accepted.length === 0) return;

    // Оптимистичные записи: локальное превью + статус «загружается» (url === null)
    const entries: ManagedImage[] = accepted.map((file) => ({
      key: uid(),
      url: null,
      preview: URL.createObjectURL(file),
      isMain: false,
    }));
    setImages((prev) => {
      const next = [...prev, ...entries];
      // Первое фото автоматически становится главным
      if (next.length > 0 && !next.some((image) => image.isMain)) {
        next[0] = { ...next[0], isMain: true };
      }
      return next;
    });

    // Параллельная загрузка; каждая плитка обновляется по своему ключу
    accepted.forEach((file, index) => {
      const entry = entries[index];
      const body = new FormData();
      body.append("file", file);
      fetch("/api/upload", { method: "POST", body })
        .then(async (res) => {
          const data = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
          if (!res.ok || !data?.url) {
            throw new Error(data?.error ?? "Сервер недоступен");
          }
          return data.url;
        })
        .then((url) => {
          setImages((prev) =>
            prev.map((image) =>
              image.key === entry.key ? { ...image, url, preview: url } : image,
            ),
          );
          // blob-превью больше не нужно — освобождаем с запасом на перерисовку
          window.setTimeout(() => URL.revokeObjectURL(entry.preview), 1500);
        })
        .catch((error: unknown) => {
          const reason = error instanceof Error ? error.message : "Попробуйте ещё раз";
          setImages((prev) => prev.filter((image) => image.key !== entry.key));
          URL.revokeObjectURL(entry.preview);
          toast({
            title: "Фото не загрузилось",
            description: `${file.name || "Файл"} — ${reason}`,
            variant: "destructive",
          });
        });
    });
  };

  const openFileDialog = () => inputRef.current?.click();

  // ---------- Сортировка перетаскиванием (dnd-kit) ----------

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setImages((prev) => {
      const from = prev.findIndex((image) => image.key === active.id);
      const to = prev.findIndex((image) => image.key === over.id);
      if (from < 0 || to < 0) return prev;
      return arrayMove(prev, from, to);
    });
  };

  // ---------- Действия с отдельной фотографией ----------

  const makeMain = (key: string) => {
    setImages((prev) => prev.map((image) => ({ ...image, isMain: image.key === key })));
  };

  const removeImage = (key: string) => {
    setImages((prev) => {
      const target = prev.find((image) => image.key === key);
      if (target?.preview.startsWith("blob:")) URL.revokeObjectURL(target.preview);
      const next = prev.filter((image) => image.key !== key);
      // Удалена главная — главной становится первая оставшаяся
      if (next.length > 0 && !next.some((image) => image.isMain)) {
        next[0] = { ...next[0], isMain: true };
      }
      return next;
    });
  };

  // ---------- Библиотека магазина ----------

  const addFromLibrary = (url: string) => {
    if (images.some((image) => image.url === url)) return;
    if (images.length >= MAX_IMAGES) {
      toast({ title: "Лимит фотографий", description: `У товара может быть не больше ${MAX_IMAGES} фото` });
      return;
    }
    setImages((prev) => {
      const next = [...prev, { key: uid(), url, preview: url, isMain: false }];
      if (next.length === 1) next[0].isMain = true;
      return next;
    });
  };

  // Общие обработки drop-зоны: вся секция — цель перетаскивания файлов
  const dropHandlers = {
    onDragEnter: (event: React.DragEvent) => {
      if (!event.dataTransfer?.types?.includes("Files")) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragActive(true);
    },
    onDragOver: (event: React.DragEvent) => {
      if (!event.dataTransfer?.types?.includes("Files")) return;
      event.preventDefault();
    },
    onDragLeave: () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragActive(false);
    },
    onDrop: (event: React.DragEvent) => {
      if (!event.dataTransfer?.files?.length) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDragActive(false);
      uploadFiles(event.dataTransfer.files);
    },
  };

  return (
    <div {...dropHandlers} className="select-none">
      {/* Зона загрузки: клик/кнопка — диалог, перетаскивание файлов — drop */}
      <div
        onClick={openFileDialog}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openFileDialog();
          }
        }}
        aria-label="Загрузить фото с компьютера"
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40",
          dragActive
            ? "border-[#CC0000] bg-[#FCE8E8]"
            : "border-gray-300 bg-[#F9F9F9] hover:border-gray-400 hover:bg-gray-50",
        )}
      >
        <span
          className={cn(
            "flex size-12 items-center justify-center rounded-full",
            dragActive ? "bg-[#CC0000] text-white" : "bg-white text-gray-500 shadow-sm",
          )}
        >
          <UploadCloud className="size-6" aria-hidden="true" />
        </span>
        <p className="text-sm font-bold text-gray-900">
          {dragActive ? "Отпустите — загрузим!" : "Перетащите фото сюда"}
        </p>
        <p className="text-xs text-gray-500">PNG, JPEG, WebP, AVIF или GIF · до 8 МБ каждое</p>
        <Button
          type="button"
          variant="outline"
          onClick={(event) => {
            event.stopPropagation();
            openFileDialog();
          }}
          className="mt-1 rounded-full border-gray-300"
        >
          <ImagePlus className="size-4" aria-hidden="true" />
          Выбрать файлы
        </Button>
        <input
          ref={inputRef}
          id="image-manager-file-input"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files?.length) uploadFiles(event.target.files);
            event.target.value = "";
          }}
        />
      </div>

      {/* Счётчик и подсказки */}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
        <span aria-live="polite">
          {images.length} из {MAX_IMAGES} фото
          {uploadingCount > 0 && ` · загружается ${uploadingCount}`}
          {mainIndex >= 0 && ` · главная — №${mainIndex + 1}`}
        </span>
        <span className="text-gray-400">
          Перетащите плитку, чтобы изменить порядок · ★ — главная фотография на карточке
        </span>
      </div>

      {/* Сетка фотографий с сортировкой */}
      {images.length > 0 && (
        <div className="mt-3">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={images.map((image) => image.key)} strategy={rectSortingStrategy}>
              <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {images.map((image, index) => (
                  <SortableTile
                    key={image.key}
                    image={image}
                    index={index}
                    onMakeMain={makeMain}
                    onRemove={removeImage}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        </div>
      )}

      {/* Библиотека магазина: модалка с фильтрами и удалением сирот */}
      <div className="mt-4">
        <Button
          type="button"
          variant="outline"
          className="w-full justify-start rounded-lg px-2 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          onClick={() => {
            setLibraryVisible(LIBRARY_PAGE);
            setLibraryOpen(true);
          }}
        >
          <ImagePlus className="size-4 text-gray-400" aria-hidden="true" />
          Добавить из библиотеки магазина
          <span className="ml-auto text-xs font-normal text-gray-400">
            {library.length} шт · свободных {freeLibrary.length}
          </span>
        </Button>
      </div>

      <LibraryModal
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        all={sortedLibrary}
        freeCount={freeLibrary.length}
        visible={visibleLibrary}
        filter={libraryFilter}
        onFilterChange={(filter) => {
          setLibraryFilter(filter);
          setLibraryVisible(LIBRARY_PAGE);
        }}
        onShowMore={() => setLibraryVisible((visible) => visible + LIBRARY_PAGE)}
        addedUrls={addedUrls}
        onAdd={addFromLibrary}
        deleting={libraryDeleting}
        onDelete={(names) => setLibraryDeleteTarget(names)}
      />

      <AlertDialog
        open={libraryDeleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setLibraryDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить файлы из библиотеки?</AlertDialogTitle>
            <AlertDialogDescription>
              Будут удалены {libraryDeleteTarget?.length ?? 0} файл(ов), не
              используемые ни одним товаром или баннером. Привязать файл
              обратно можно будет только повторной загрузкой или импортом.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              disabled={libraryDeleting}
              onClick={() => {
                const names = libraryDeleteTarget;
                setLibraryDeleteTarget(null);
                if (names && names.length > 0) void deleteLibraryImages(names);
              }}
            >
              {libraryDeleting ? "Удаляем…" : "Удалить"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Плитка фотографии: превью, «звёздочка» главной, удаление, drag-захват */
function SortableTile({
  image,
  index,
  onMakeMain,
  onRemove,
}: {
  image: ManagedImage;
  index: number;
  onMakeMain: (key: string) => void;
  onRemove: (key: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: image.key,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "relative aspect-square overflow-hidden rounded-xl bg-[#F7F7F7] ring-1 transition-shadow",
        image.isMain ? "ring-2 ring-[#CC0000]" : "ring-gray-200",
        isDragging ? "z-10 shadow-lg ring-2 ring-[#CC0000]" : "hover:ring-gray-400",
      )}
      {...attributes}
      {...listeners}
      aria-label={`Фото №${index + 1}. Перетащите, чтобы изменить порядок${image.isMain ? ", главная фотография" : ""}`}
    >
      {/* blob-превью во время загрузки без оптимизации Next */}
      <img
        src={image.preview}
        alt=""
        draggable={false}
        className={cn("pointer-events-none size-full object-cover", image.url === null && "opacity-60")}
      />

      {/* Оверлей загрузки */}
      {image.url === null && (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-white/60 text-[11px] font-semibold text-gray-600">
          <Loader2 className="size-5 animate-spin text-[#CC0000]" aria-hidden="true" />
          Загрузка…
        </span>
      )}

      {/* Ручка перетаскивания */}
      <span
        className="absolute left-1.5 top-1.5 flex size-7 cursor-grab items-center justify-center rounded-full bg-white/95 text-gray-500 shadow-sm active:cursor-grabbing"
        aria-hidden="true"
      >
        <GripVertical className="size-4" />
      </span>

      {/* Удаление */}
      <button
        type="button"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={() => onRemove(image.key)}
        aria-label={`Удалить фото №${index + 1}`}
        className="absolute right-1.5 top-1.5 flex size-7 items-center justify-center rounded-full bg-white/95 text-gray-500 shadow-sm transition-colors hover:bg-white hover:text-[#CC0000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40"
      >
        <Trash2 className="size-3.5" aria-hidden="true" />
      </button>

      {/* Главная фотография: активная — бейдж, иначе кнопка-звёздочка */}
      {image.isMain ? (
        <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-[#CC0000] px-2 py-1 text-[11px] font-bold leading-none text-white shadow-sm">
          <Star className="size-3 fill-white" aria-hidden="true" />
          Главная
        </span>
      ) : (
        <button
          type="button"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onMakeMain(image.key)}
          aria-label={`Сделать фото №${index + 1} главным`}
          className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-1 text-[11px] font-semibold leading-none text-gray-600 shadow-sm transition-colors hover:bg-white hover:text-[#CC0000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40"
        >
          <Star className="size-3" aria-hidden="true" />
          Главная?
        </button>
      )}
    </li>
  );
}


/** Порция библиотеки, показываемая за раз */
const LIBRARY_PAGE = 48;

/** Относительное имя для DELETE /api/images: /images/uploads/x.webp → uploads/x.webp */
function libraryFileName(url: string): string | null {
  const match = /^\/images\/(uploads\/[^/]+)$/.exec(url);
  return match ? match[1] : null;
}

/**
 * Модалка библиотеки фото: фильтры «Все / Свободные», сетка с бейджами
 * использования, пагинация порциями, удаление файлов-сирот.
 */
function LibraryModal({
  open,
  onOpenChange,
  all,
  freeCount,
  visible,
  filter,
  onFilterChange,
  onShowMore,
  addedUrls,
  onAdd,
  deleting,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  all: LibraryImage[];
  freeCount: number;
  visible: LibraryImage[];
  filter: "all" | "free";
  onFilterChange: (filter: "all" | "free") => void;
  onShowMore: () => void;
  addedUrls: Set<string>;
  onAdd: (url: string) => void;
  deleting: boolean;
  onDelete: (names: string[]) => void;
}) {
  const hasMore =
    filter === "all" ? visible.length < all.length : visible.length < freeCount;

  const deleteFreeAll = () => {
    const names = visible
      .filter((image) => image.usedBy === null && !addedUrls.has(image.url))
      .map((image) => libraryFileName(image.url))
      .filter((name): name is string => name !== null);
    if (names.length > 0) onDelete(names);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] flex-col overflow-hidden sm:max-w-[min(1100px,95vw)]">
        <DialogHeader>
          <DialogTitle>Библиотека фото</DialogTitle>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={filter === "all" ? "default" : "outline"}
            onClick={() => onFilterChange("all")}
          >
            Все ({all.length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={filter === "free" ? "default" : "outline"}
            onClick={() => onFilterChange("free")}
          >
            Свободные ({freeCount})
          </Button>
          {filter === "free" && freeCount > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="ml-auto border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
              disabled={deleting}
              onClick={deleteFreeAll}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              Удалить все свободные ({freeCount})
            </Button>
          )}
        </div>

        {visible.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-400">
            {filter === "free"
              ? "Свободных файлов нет — все используются в товарах и баннерах."
              : "Библиотека пуста — загрузите фото в карточки, и они появятся здесь."}
          </p>
        ) : (
          <div className="thin-scrollbar grid flex-1 grid-cols-3 gap-3 overflow-y-auto pr-1 sm:grid-cols-6 lg:grid-cols-8">
            {visible.map((image) => {
              const added = addedUrls.has(image.url);
              const free = image.usedBy === null && !added;
              const name = libraryFileName(image.url);
              return (
                <div key={image.url} className="relative">
                  <button
                    type="button"
                    disabled={added}
                    onClick={() => onAdd(image.url)}
                    aria-label={added ? `Уже добавлено: ${image.url}` : `Добавить фото: ${image.url}`}
                    className={cn(
                      "block aspect-square w-full overflow-hidden rounded-lg bg-[#F7F7F7] ring-1 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]",
                      added
                        ? "cursor-default opacity-50 ring-gray-200"
                        : "cursor-pointer ring-gray-200 hover:ring-gray-400 active:scale-95",
                    )}
                  >
                    <img src={image.url} alt="" className="size-full object-cover" loading="lazy" />
                    {added && (
                      <span className="absolute inset-0 flex items-center justify-center bg-white/60">
                        <Check className="size-5 text-emerald-600" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                  {free && name && (
                    <button
                      type="button"
                      title="Удалить из библиотеки"
                      onClick={() => onDelete([name])}
                      className="absolute right-1 top-1 rounded bg-white/90 p-1 text-gray-500 shadow transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {image.usedBy && (
                    <span className="absolute inset-x-1 bottom-1 truncate rounded bg-black/60 px-1 py-0.5 text-[10px] leading-tight text-white">
                      {image.usedBy}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {hasMore && (
          <Button type="button" variant="ghost" className="mx-auto" onClick={onShowMore}>
            Показать ещё {Math.min(LIBRARY_PAGE, (filter === "all" ? all.length : freeCount) - visible.length)}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}