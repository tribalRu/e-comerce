"use client";

// Раздел «Отзывы» админ-панели: модерация отзывов покупателей.
// Фильтры (товар и автор - мультивыбор, оценка) применяются на сервере,
// список авторов ищется на клиенте - без регистрозависимости SQLite.
// Удаление безвозвратное: DELETE /api/admin/reviews/[id] убирает отзыв и его фото.

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  Loader2,
  MessageSquareOff,
  Star,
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { pluralize } from "../utils";
import type {
  AdminReview,
  AdminReviewAuthor,
  AdminReviewsPage,
  Product,
} from "../types";

// Размер страницы: фильтры и total считаются на сервере
const PAGE_SIZE = 50;

const RATING_OPTIONS = [
  { value: "all", label: "Все оценки" },
  { value: "5", label: "5 звёзд" },
  { value: "4", label: "4 звезды" },
  { value: "3", label: "3 звезды" },
  { value: "2", label: "2 звезды" },
  { value: "1", label: "1 звезда" },
] as const;

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Звёзды оценки 1..5 */
function Stars({ rating }: { rating: number }) {
  return (
    <span className="flex items-center gap-0.5" aria-label={`Оценка ${rating} из 5`}>
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          key={index}
          aria-hidden="true"
          className={cn(
            "size-3.5",
            index < rating
              ? "fill-amber-400 text-amber-400"
              : "fill-transparent text-gray-300",
          )}
        />
      ))}
    </span>
  );
}

/** Мультивыбор в стиле фильтра «Управления заказами» (товары, авторы) */
function MultiSelectFilter<T extends string | number>({
  items,
  value,
  onChange,
  placeholder,
  ariaLabel,
  listId,
}: {
  items: { id: T; label: string }[];
  value: T[];
  onChange: (ids: T[]) => void;
  placeholder: string;
  ariaLabel: string;
  listId: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selected = useMemo(
    () => items.filter((item) => value.includes(item.id)),
    [items, value],
  );
  // toLowerCase в JS покрывает и кириллицу, и латиницу
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((item) => item.label.toLowerCase().includes(q)) : items;
  }, [items, query]);
  const allFoundSelected =
    found.length > 0 && found.every((item) => value.includes(item.id));

  const toggle = (id: T) => {
    onChange(value.includes(id) ? value.filter((item) => item !== id) : [...value, id]);
  };

  const toggleAllFound = () => {
    const ids = found.map((item) => item.id);
    if (allFoundSelected) onChange(value.filter((id) => !ids.includes(id)));
    else onChange([...value, ...ids.filter((id) => !value.includes(id))]);
  };

  const close = () => {
    setOpen(false);
    setQuery("");
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1 sm:min-w-[280px]">
      <div
        onClick={() => setOpen(true)}
        className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-full border border-transparent bg-[#F7F7F7] px-3 py-1.5"
      >
        {selected.map((item) => (
          <span
            key={item.id}
            className="inline-flex max-w-full items-center gap-1 rounded-md bg-[#CC0000]/10 py-0.5 pl-2 pr-1 text-xs text-gray-900"
          >
            <span className="max-w-[160px] truncate">{item.label}</span>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                toggle(item.id);
              }}
              aria-label={`Убрать ${item.label}`}
              className="px-1 text-sm leading-none text-gray-500 hover:text-gray-900"
            >
              ×
            </button>
          </span>
        ))}
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
          placeholder={selected.length === 0 ? placeholder : ""}
          aria-label={ariaLabel}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          className="h-7 min-w-[120px] flex-1 border-none bg-transparent text-sm text-gray-900 outline-none placeholder:text-gray-400"
        />
      </div>

      {open ? (
        <div
          id={listId}
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-80 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-1 pb-1.5">
            <button
              type="button"
              onClick={toggleAllFound}
              disabled={found.length === 0}
              className="px-1 py-1 text-left text-xs font-semibold text-[#CC0000] disabled:text-gray-400"
            >
              {allFoundSelected
                ? "Снять выбор со всех найденных"
                : `Выбрать все найденные (${found.length})`}
            </button>
            {value.length > 0 ? (
              <button
                type="button"
                onClick={() => onChange([])}
                className="px-1 py-1 text-xs font-semibold text-[#CC0000]"
              >
                Очистить
              </button>
            ) : null}
          </div>
          {found.length === 0 ? (
            <p className="px-2 py-2 text-sm text-gray-500">Ничего не найдено</p>
          ) : (
            found.map((item) => {
              const checked = value.includes(item.id);
              return (
                <label
                  key={item.id}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-gray-900",
                    checked && "bg-[#CC0000]/5",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(item.id)}
                  />
                  <span className="min-w-0 break-words">{item.label}</span>
                </label>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}

export function ReviewsTab({ products }: { products: Product[] }) {
  const { toast } = useToast();
  const [data, setData] = useState<AdminReviewsPage | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [productFilter, setProductFilter] = useState<number[]>([]);
  // Справочник авторов: поиск по имени идёт в JS, на сервер уходят точные id
  const [authors, setAuthors] = useState<AdminReviewAuthor[] | null>(null);
  const [authorFilter, setAuthorFilter] = useState<string[]>([]);
  const [ratingFilter, setRatingFilter] = useState("all");
  const [reportedOnly, setReportedOnly] = useState(false);
  const [page, setPage] = useState(1);
  // Меняется после удаления: перечитываем текущую страницу
  const [reloadKey, setReloadKey] = useState(0);
  const [deleting, setDeleting] = useState<AdminReview | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/reviews/authors", { cache: "no-store", signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((list: AdminReviewAuthor[]) => setAuthors(list))
      .catch((fetchError: unknown) => {
        if (fetchError instanceof DOMException && fetchError.name === "AbortError") return;
        setAuthors([]);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (productFilter.length > 0) params.set("productIds", productFilter.join(","));
    if (authorFilter.length > 0) params.set("userIds", authorFilter.join(","));
    if (ratingFilter !== "all") params.set("rating", ratingFilter);
    if (reportedOnly) params.set("reported", "1");
    params.set("page", String(page));
    params.set("limit", String(PAGE_SIZE));

    setLoading(true);
    setError(false);
    fetch(`/api/admin/reviews?${params}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((result: AdminReviewsPage) => setData(result))
      .catch((fetchError: unknown) => {
        if (fetchError instanceof DOMException && fetchError.name === "AbortError") return;
        setData({ items: [], total: 0 });
        setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [productFilter, authorFilter, ratingFilter, reportedOnly, page, reloadKey]);

  const pageCount = data === null ? 1 : Math.max(1, Math.ceil(data.total / PAGE_SIZE));

  const confirmDelete = async () => {
    const review = deleting;
    if (!review) return;
    setDeleteBusy(true);
    try {
      const res = await fetch(`/api/admin/reviews/${review.id}`, { method: "DELETE" });
      if (res.ok) {
        setDeleting(null);
        // Последняя строка страницы: уходим на предыдущую, иначе перечитываем
        if (data?.items.length === 1 && page > 1) setPage((value) => value - 1);
        else setReloadKey((value) => value + 1);
        toast({ title: "Отзыв удалён", description: review.product.name });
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
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <MultiSelectFilter
          items={products.map((product) => ({ id: product.id, label: product.name }))}
          value={productFilter}
          onChange={(ids) => {
            setProductFilter(ids);
            setPage(1);
          }}
          placeholder="Фильтр по товарам"
          ariaLabel="Фильтр по товарам"
          listId="admin-reviews-product-list"
        />
        <MultiSelectFilter
          items={(authors ?? []).map((author) => ({ id: author.id, label: author.name }))}
          value={authorFilter}
          onChange={(ids) => {
            setAuthorFilter(ids);
            setPage(1);
          }}
          placeholder={authors === null ? "Загружаем авторов…" : "Фильтр по автору"}
          ariaLabel="Фильтр по автору"
          listId="admin-reviews-author-list"
        />
        <Select
          value={ratingFilter}
          onValueChange={(value) => {
            setRatingFilter(value);
            setPage(1);
          }}
        >
          <SelectTrigger
            aria-label="Фильтр по оценке"
            className="h-10 w-full rounded-full border-transparent bg-[#F7F7F7] text-sm sm:w-44"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RATING_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <button
          type="button"
          aria-pressed={reportedOnly}
          onClick={() => {
            setReportedOnly((value) => !value);
            setPage(1);
          }}
          className={cn(
            "inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition-colors",
            reportedOnly
              ? "border-[#CC0000] bg-[#FCE8E8] text-[#CC0000]"
              : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50",
          )}
        >
          <AlertTriangle className="size-4" aria-hidden="true" />
          С жалобами
        </button>
      </div>

      <div className="mt-4">
        {data === null && !error ? (
          <div className="space-y-2.5">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-16 w-full rounded-lg" />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-gray-300 py-12 text-center">
            <MessageSquareOff className="size-10 text-gray-300" aria-hidden="true" />
            <p className="text-sm font-bold text-gray-900">Не удалось загрузить отзывы</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => setReloadKey((value) => value + 1)}
              className="rounded-full"
            >
              Повторить
            </Button>
          </div>
        ) : data !== null && data.items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-gray-300 py-12 text-center">
            <MessageSquareOff className="size-10 text-gray-300" aria-hidden="true" />
            <p className="text-sm font-bold text-gray-900">
              {data.total === 0 && page === 1
                ? productFilter.length > 0 || authorFilter.length > 0 || ratingFilter !== "all" || reportedOnly
                  ? "Ничего не нашлось"
                  : "Отзывов пока нет"
                : "На этой странице пусто"}
            </p>
            <p className="max-w-xs text-xs text-gray-500">
              {productFilter.length > 0 || authorFilter.length > 0 || ratingFilter !== "all" || reportedOnly
                ? "Попробуйте изменить фильтры."
                : page > 1
                  ? "Вернитесь на предыдущую страницу."
                  : "Отзывы появятся, когда покупатели оценят товары."}
            </p>
          </div>
        ) : data !== null ? (
          <div className="overflow-hidden rounded-lg border border-gray-200">
            <div className="thin-scrollbar max-h-[65vh] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-[120px]">Дата</TableHead>
                    <TableHead>Товар</TableHead>
                    <TableHead className="w-[110px]">Оценка</TableHead>
                    <TableHead>Отзыв</TableHead>
                    <TableHead className="hidden lg:table-cell">Фото</TableHead>
                    <TableHead className="w-[90px]">Жалобы</TableHead>
                    <TableHead className="w-[64px] text-right">Действия</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.items.map((review) => (
                    <TableRow key={review.id} className="cursor-default align-top">
                      <TableCell className="whitespace-nowrap text-xs text-gray-500">
                        {formatDate(review.createdAt)}
                      </TableCell>
                      <TableCell className="max-w-[220px]">
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#F7F7F7] ring-1 ring-gray-200/70">
                            {review.product.image ? (
                              <Image
                                src={review.product.image}
                                alt=""
                                fill
                                sizes="40px"
                                unoptimized
                                className="object-contain"
                              />
                            ) : (
                              <ImageOff
                                className="size-4 text-gray-300"
                                aria-label="Нет фотографии"
                              />
                            )}
                          </div>
                          <p className="min-w-0 truncate text-sm font-semibold text-gray-900">
                            {review.product.name}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Stars rating={review.rating} />
                      </TableCell>
                      <TableCell className="max-w-[360px]">
                        {review.title ? (
                          <p className="text-sm font-semibold text-gray-900">{review.title}</p>
                        ) : null}
                        <p className="line-clamp-3 text-sm text-gray-600" title={review.text}>
                          {review.text}
                        </p>
                        <p className="mt-1 text-xs text-gray-400">{review.author}</p>
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        {review.photos.length === 0 ? (
                          <span className="text-xs text-gray-300">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {review.photos.map((photo) => (
                              <a
                                key={photo}
                                href={photo}
                                target="_blank"
                                rel="noreferrer"
                                className="relative size-10 overflow-hidden rounded-md ring-1 ring-gray-200 transition-opacity hover:opacity-80"
                                title="Открыть фото"
                              >
                                <Image
                                  src={photo}
                                  alt="Фото отзыва"
                                  fill
                                  sizes="40px"
                                  unoptimized
                                  className="object-cover"
                                />
                              </a>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        {review.reportsCount > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#FCE8E8] px-2 py-0.5 text-xs font-semibold text-[#CC0000]">
                            <AlertTriangle className="size-3" aria-hidden="true" />
                            {review.reportsCount}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-300">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setDeleting(review)}
                          aria-label={`Удалить отзыв: ${review.product.name}`}
                          className="size-9 rounded-full text-[#CC0000] hover:bg-[#FCE8E8] hover:text-[#A80000]"
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400">
        <p aria-live="polite">
          {data === null
            ? "Загружаем…"
            : `${data.total} ${pluralize(data.total, "отзыв", "отзыва", "отзывов")}`}
          {loading && data !== null ? " · обновляем…" : ""}
        </p>
        {pageCount > 1 ? (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={page <= 1 || loading}
              className="rounded-full"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
              Назад
            </Button>
            <span className="whitespace-nowrap">
              Страница {Math.min(page, pageCount)} из {pageCount}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
              disabled={page >= pageCount || loading}
              className="rounded-full"
            >
              Вперёд
              <ChevronRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </div>

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !deleteBusy) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить отзыв?</AlertDialogTitle>
            <AlertDialogDescription>
              Отзыв «{deleting?.product.name}» и все прикреплённые к нему фото будут удалены
              навсегда. Восстановить их нельзя.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteBusy}>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void confirmDelete();
              }}
              disabled={deleteBusy}
              className="bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              {deleteBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
