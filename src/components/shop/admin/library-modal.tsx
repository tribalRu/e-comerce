"use client";

// Общая модалка библиотеки фото (используется в карточке товара и в баннерах).
// Фильтры «Все / Свободные» со счётчиками, сортировка «новые сверху»,
// бейджи использования, пагинация порциями и удаление файлов-сирот.
// Подтверждение удаления — на стороне потребителя (onDelete получает имена).

import { useMemo, useState } from "react";
import { Check, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/** Запись библиотеки фото (GET /api/images?meta=1) */
export interface LibraryImage {
  url: string;
  /** Дата файла (mtime) в ISO — для сортировки «новые сверху» */
  addedAt: string;
  /** Кто использует файл; null — сирота (ни один потребитель не ссылается) */
  usedBy: string | null;
}

/** Порция библиотеки, показываемая за раз */
const LIBRARY_PAGE = 48;

const DEFAULT_EMPTY_ALL = "Библиотека пуста.";
const DEFAULT_EMPTY_FREE = "Свободных файлов нет — все используются.";

export interface LibraryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Полный список файлов библиотеки (каталог определяется потребителем) */
  items: LibraryImage[];
  /** URL, уже выбранные потребителем в текущем состоянии: помечаются и исключаются из «свободных» */
  addedUrls: Set<string>;
  /** Клик по плитке — добавить/выбрать файл */
  onAdd: (url: string) => void;
  /** Удаление свободных файлов; не задан — кнопки удаления скрыты */
  onDelete?: (names: string[]) => void;
  deleting?: boolean;
  /** Класс аспекта плитки: "aspect-square" для фото, "aspect-[2/1]" для постеров */
  tileAspect?: string;
  emptyAllText?: string;
  emptyFreeText?: string;
}

export function LibraryModal({
  open,
  onOpenChange,
  title,
  items,
  addedUrls,
  onAdd,
  onDelete,
  deleting = false,
  tileAspect = "aspect-square",
  emptyAllText = DEFAULT_EMPTY_ALL,
  emptyFreeText = DEFAULT_EMPTY_FREE,
}: LibraryModalProps) {
  const [filter, setFilter] = useState<"all" | "free">("all");
  const [visibleCount, setVisibleCount] = useState(LIBRARY_PAGE);

  // При каждом открытии — с начала списка и фильтр «Все» (сброс без эффекта).
  const handleOpenChange = (next: boolean) => {
    if (next) {
      setFilter("all");
      setVisibleCount(LIBRARY_PAGE);
    }
    onOpenChange(next);
  };

  const sorted = useMemo(
    () => [...items].sort((left, right) => right.addedAt.localeCompare(left.addedAt)),
    [items],
  );
  const free = useMemo(
    () => sorted.filter((image) => image.usedBy === null && !addedUrls.has(image.url)),
    [sorted, addedUrls],
  );
  const list = filter === "free" ? free : sorted;
  const visible = list.slice(0, visibleCount);
  const hasMore = visible.length < list.length;

  const deleteFreeAll = () => {
    const names = free
      .map((image) => libraryFileName(image.url))
      .filter((name): name is string => name !== null);
    if (names.length > 0) onDelete?.(names);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[88vh] flex-col overflow-hidden sm:max-w-[min(1100px,95vw)]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={filter === "all" ? "default" : "outline"}
            onClick={() => {
              setFilter("all");
              setVisibleCount(LIBRARY_PAGE);
            }}
          >
            Все ({sorted.length})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={filter === "free" ? "default" : "outline"}
            onClick={() => {
              setFilter("free");
              setVisibleCount(LIBRARY_PAGE);
            }}
          >
            Свободные ({free.length})
          </Button>
          {onDelete && filter === "free" && free.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="ml-auto border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
              disabled={deleting}
              onClick={deleteFreeAll}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              Удалить все свободные ({free.length})
            </Button>
          )}
        </div>

        {visible.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-400">
            {filter === "free" ? emptyFreeText : emptyAllText}
          </p>
        ) : (
          <div
            className={cn(
              "thin-scrollbar grid flex-1 gap-3 overflow-y-auto pr-1",
              tileAspect === "aspect-square"
                ? "grid-cols-3 sm:grid-cols-6 lg:grid-cols-8"
                : "grid-cols-2 sm:grid-cols-4",
            )}
          >
            {visible.map((image) => {
              const added = addedUrls.has(image.url);
              const freeOne = image.usedBy === null && !added;
              const name = libraryFileName(image.url);
              return (
                <div key={image.url} className="relative">
                  <button
                    type="button"
                    disabled={added}
                    onClick={() => onAdd(image.url)}
                    aria-label={added ? `Уже добавлено: ${image.url}` : `Добавить фото: ${image.url}`}
                    className={cn(
                      "block w-full overflow-hidden rounded-lg bg-[#F7F7F7] ring-1 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]",
                      tileAspect,
                      added
                        ? "cursor-default opacity-50 ring-gray-200"
                        : "cursor-pointer ring-gray-200 hover:ring-gray-400 active:scale-95",
                    )}
                  >
                    <img src={image.url} alt="" className="size-full object-contain" loading="lazy" />
                    {added && (
                      <span className="absolute inset-0 flex items-center justify-center bg-white/60">
                        <Check className="size-5 text-emerald-600" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                  {onDelete && freeOne && name && (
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
          <Button type="button" variant="ghost" className="mx-auto" onClick={() => setVisibleCount((count) => count + LIBRARY_PAGE)}>
            Показать ещё {Math.min(LIBRARY_PAGE, list.length - visible.length)}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Относительное имя для DELETE /api/images: /images/uploads/x.webp → uploads/x.webp */
export function libraryFileName(url: string): string | null {
  const match = /^\/images\/((?:uploads|hero)\/[^/]+)$/.exec(url);
  return match ? match[1] : null;
}
