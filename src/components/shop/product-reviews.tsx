"use client";

// Отзывы товара на витрине: сводка с распределением оценок, галерея фото,
// сортировка/фильтр и список отзывов с оценкой «полезно / не полезно».
// Данные - GET /api/products/[id]/reviews; пишут отзывы в личном кабинете.
// Оценка отзыва - один раз и без изменения: POST .../reviews/[reviewId]/vote.
// Жалоба - POST .../reviews/[reviewId]/report.

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown, Star, ThumbsDown, ThumbsUp } from "lucide-react";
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { pluralize } from "./utils";

type VoteValue = "helpful" | "not_helpful";
type ReportReason = "spam" | "offensive" | "off_topic" | "other";
type SortMode = "new" | "highest" | "lowest" | "helpful";

const SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: "new", label: "Сначала новые" },
  { value: "highest", label: "Сначала с высокой оценкой" },
  { value: "lowest", label: "Сначала с низкой оценкой" },
  { value: "helpful", label: "Сначала полезные" },
];

const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: "spam", label: "Спам или реклама" },
  { value: "offensive", label: "Оскорбления или грубость" },
  { value: "off_topic", label: "Не относится к товару" },
  { value: "other", label: "Другое" },
];

// Сколько отзывов показываем сразу; остальные - по кнопке
const REVIEWS_STEP = 5;

interface ReviewItem {
  id: number;
  rating: number;
  title: string;
  text: string;
  photos: string[];
  createdAt: string;
  author: string;
  helpfulCount: number;
  notHelpfulCount: number;
  myVote: VoteValue | null;
  myReported: boolean;
  /** Подтверждённая покупка (сейчас все отзывы такие) */
  verified: boolean;
}

interface ReviewSummary {
  rating: number;
  count: number;
  /** По индексам: 0 - 1 звезда … 4 - 5 звёзд */
  distribution: number[];
  /** Доля ответивших «рекомендую» (0, если ответов ещё нет) */
  recommendPercent: number;
  /** Сколько раз товар рекомендовали */
  recommendCount: number;
}

function Stars({ rating, size = "size-4" }: { rating: number; size?: string }) {
  return (
    <span className="flex items-center gap-0.5" aria-label={`Оценка ${rating} из 5`}>
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          className={`${size} ${
            value <= rating ? "fill-amber-400 text-amber-400" : "text-gray-300"
          }`}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

const pillClass =
  "inline-flex h-9 items-center gap-2 rounded-full border border-gray-300 bg-white px-3 text-sm text-gray-700 transition-colors hover:bg-gray-50";

/** Сортировка отзывов: одиночный выбор в пилюле, как в референсе */
function SortDropdown({
  value,
  onChange,
}: {
  value: SortMode;
  onChange: (mode: SortMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = SORT_OPTIONS.find((option) => option.value === value) ?? SORT_OPTIONS[0];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={pillClass} aria-label="Сортировка отзывов">
          Сортировка: <span className="font-semibold">{current.label}</span>
          <ChevronDown className="size-4" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-1">
        {SORT_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => {
              onChange(option.value);
              setOpen(false);
            }}
            className={`flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm transition-colors hover:bg-gray-50 ${
              option.value === value ? "font-semibold text-gray-900" : "text-gray-600"
            }`}
          >
            <span className="w-3 text-[#CC0000]">{option.value === value ? "•" : ""}</span>
            {option.label}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** Фильтр по оценкам: чекбоксы 5…1, можно несколько */
function RatingsDropdown({
  value,
  onChange,
}: {
  value: number[];
  onChange: (ratings: number[]) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={pillClass} aria-label="Фильтр по оценкам">
          {value.length === 0 ? "Все оценки" : `Оценки: ${[...value].sort((a, b) => b - a).join(", ")}`}
          <ChevronDown className="size-4" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-2">
        {[5, 4, 3, 2, 1].map((stars) => (
          <label
            key={stars}
            className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
          >
            <input
              type="checkbox"
              checked={value.includes(stars)}
              onChange={() =>
                onChange(
                  value.includes(stars)
                    ? value.filter((rating) => rating !== stars)
                    : [...value, stars],
                )
              }
            />
            {stars} {pluralize(stars, "звезда", "звезды", "звёзд")}
          </label>
        ))}
      </PopoverContent>
    </Popover>
  );
}

export function ProductReviews({ productId }: { productId: number }) {
  const [data, setData] = useState<{ summary: ReviewSummary; reviews: ReviewItem[] } | null>(
    null,
  );
  const [error, setError] = useState(false);
  const [voteBusy, setVoteBusy] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ reviewId: number; text: string } | null>(null);
  const [reporting, setReporting] = useState<ReviewItem | null>(null);
  const [reportReason, setReportReason] = useState<ReportReason>("spam");
  const [reportBusy, setReportBusy] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>("new");
  const [withPhotos, setWithPhotos] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  // Клик по строке распределения или чекбокс в «Все оценки» - мультивыбор
  const [ratingFilter, setRatingFilter] = useState<number[]>([]);
  const [visibleCount, setVisibleCount] = useState(REVIEWS_STEP);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/products/${productId}/reviews`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((payload: { summary: ReviewSummary; reviews: ReviewItem[] }) =>
        setData(payload),
      )
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [productId]);

  // Фильтр из меню рейтинга в шапке товара: оценка или сброс (null)
  useEffect(() => {
    const onFilter = (event: Event) => {
      const rating = (event as CustomEvent<number | null>).detail;
      setRatingFilter(rating === null ? [] : [rating]);
      setVisibleCount(REVIEWS_STEP);
    };
    window.addEventListener("product-reviews:filter", onFilter);
    return () => window.removeEventListener("product-reviews:filter", onFilter);
  }, []);

  const patchReview = (reviewId: number, patch: Partial<ReviewItem>) => {
    setData((previous) =>
      previous
        ? {
            ...previous,
            reviews: previous.reviews.map((item) =>
              item.id === reviewId ? { ...item, ...patch } : item,
            ),
          }
        : previous,
    );
  };

  const vote = async (review: ReviewItem, helpful: boolean) => {
    if (review.myVote || voteBusy !== null) return;
    setVoteBusy(review.id);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/products/${productId}/reviews/${review.id}/vote`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ helpful }),
        },
      );
      const payload = (await res.json().catch(() => null)) as {
        myVote?: VoteValue | null;
        error?: string;
      } | null;

      if (res.ok || res.status === 409) {
        patchReview(review.id, {
          myVote: payload?.myVote ?? (helpful ? "helpful" : "not_helpful"),
          helpfulCount: review.helpfulCount + (res.ok && helpful ? 1 : 0),
          notHelpfulCount: review.notHelpfulCount + (res.ok && !helpful ? 1 : 0),
        });
        if (res.status === 409) {
          setNotice({ reviewId: review.id, text: "Вы уже оценили этот отзыв" });
        }
      } else {
        setNotice({
          reviewId: review.id,
          text: payload?.error ?? "Не удалось сохранить оценку",
        });
      }
    } catch {
      setNotice({ reviewId: review.id, text: "Сервер недоступен — попробуйте позже" });
    } finally {
      setVoteBusy(null);
    }
  };

  const sendReport = async () => {
    if (!reporting) return;
    setReportBusy(true);
    try {
      const res = await fetch(
        `/api/products/${productId}/reviews/${reporting.id}/report`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ reason: reportReason }),
        },
      );
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (res.ok || res.status === 409) {
        patchReview(reporting.id, { myReported: true });
        setReporting(null);
      } else {
        setNotice({
          reviewId: reporting.id,
          text: payload?.error ?? "Не удалось отправить жалобу",
        });
      }
    } catch {
      setNotice({ reviewId: reporting.id, text: "Сервер недоступен — попробуйте позже" });
    } finally {
      setReportBusy(false);
    }
  };

  const reviews = data?.reviews ?? [];
  const photoGallery = useMemo(
    () => reviews.flatMap((review) => review.photos).slice(0, 12),
    [reviews],
  );
  const shownReviews = useMemo(() => {
    const list = reviews.filter(
      (review) =>
        (ratingFilter.length === 0 || ratingFilter.includes(review.rating)) &&
        (!withPhotos || review.photos.length > 0) &&
        (!verifiedOnly || review.verified),
    );
    if (sortMode === "helpful") {
      list.sort(
        (a, b) => b.helpfulCount - a.helpfulCount || b.rating - a.rating,
      );
    } else if (sortMode === "highest") {
      list.sort((a, b) => b.rating - a.rating);
    } else if (sortMode === "lowest") {
      list.sort((a, b) => a.rating - b.rating);
    }
    return list;
  }, [reviews, sortMode, withPhotos, verifiedOnly, ratingFilter]);

  const distribution = data?.summary.distribution ?? [0, 0, 0, 0, 0];

  return (
    <section
      id="product-reviews"
      className="shop-container mt-10 scroll-mt-24 sm:mt-14"
      aria-label="Отзывы покупателей"
    >
      {/* Как у «Об этом товаре»: подложка захватывает заголовок и содержимое */}
      <div className="rounded-lg bg-[#F7F7F7] p-3 sm:p-4">
        <h2 className="py-2 text-center text-xl font-bold tracking-tight text-gray-900 sm:text-2xl">
          Отзывы и оценки
        </h2>
        <div className="mt-2">
      {error ? (
        <p className="mt-3 text-base text-gray-500">
          Не удалось загрузить отзывы. Обновите страницу позже.
        </p>
      ) : data === null ? (
        <p className="mt-3 text-base text-gray-400">Загружаем…</p>
      ) : data.summary.count === 0 ? (
        <p className="mt-3 text-base text-gray-500">
          Пока нет отзывов. Купили товар? Оставьте отзыв в личном кабинете.
        </p>
      ) : (
        <>
          {/* Сводка: средняя оценка, распределение и доля рекомендаций */}
          <div className="mt-4 rounded-xl border border-gray-200 bg-white p-5 sm:p-6">
            <div className="flex flex-col gap-6 md:grid md:grid-cols-3 md:gap-0 md:divide-x md:divide-gray-200">
              {/* Блок 1: средняя оценка */}
              <div className="flex flex-col justify-center md:pr-6">
                <div className="flex items-center gap-3">
                  <span className="text-4xl font-bold leading-none text-gray-900">
                    {data.summary.rating.toFixed(1)}
                  </span>
                  <div>
                    <Stars rating={Math.round(data.summary.rating)} size="size-5" />
                    <p className="mt-1 text-sm text-gray-500">
                      {data.summary.count}{" "}
                      {pluralize(data.summary.count, "отзыв", "отзыва", "отзывов")}
                    </p>
                  </div>
                </div>
              </div>

              {/* Блок 2: распределение, строка - кликабельный фильтр */}
              {/* px-3 вместо px-6: ширина контента как у крайних блоков (track - 24px) */}
              <div className="flex flex-col justify-center gap-0 md:px-3">
                {[5, 4, 3, 2, 1].map((stars) => {
                  const count = distribution[stars - 1] ?? 0;
                  const percent =
                    data.summary.count > 0 ? Math.round((count / data.summary.count) * 100) : 0;
                  const active = ratingFilter.includes(stars);
                  return (
                    <button
                      key={stars}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setRatingFilter(
                          active
                            ? ratingFilter.filter((rating) => rating !== stars)
                            : [...ratingFilter, stars],
                        );
                        setVisibleCount(REVIEWS_STEP);
                      }}
                      className={`flex cursor-pointer items-center gap-2 rounded px-1 text-sm leading-tight transition-colors ${
                        active
                          ? "bg-[#FCE8E8] text-[#CC0000]"
                          : "text-gray-600 hover:bg-gray-50 hover:text-[#CC0000]"
                      }`}
                    >
                      {/* Подчёркивание как у ссылки: строка кликабельна */}
                      <span className="w-16 text-left underline decoration-gray-300 underline-offset-2">
                        {stars} {pluralize(stars, "звезда", "звезды", "звёзд")}
                      </span>
                      <span
                        className="h-3 flex-1 overflow-hidden rounded-full bg-gray-100"
                        role="img"
                        aria-label={`${stars}: ${percent}%`}
                      >
                        <span
                          className={`block h-full rounded-full ${
                            active ? "bg-[#CC0000]" : "bg-emerald-600"
                          }`}
                          style={{ width: `${percent}%` }}
                        />
                      </span>
                      <span className="w-10 text-right">{percent}%</span>
                    </button>
                  );
                })}
              </div>

              {/* Блок 3: рекомендации и отзыв */}
              <div className="flex flex-col items-center justify-center gap-3 text-center">
                <div className="flex items-center gap-2">
                  {/* Круг нейтральный, зелёным выделен только процент рекомендаций */}
                  <span
                    className={`flex size-12 shrink-0 items-center justify-center rounded-full border-2 border-gray-300 bg-white text-sm font-bold ${
                      data.summary.recommendCount > 0 ? "text-emerald-700" : "text-gray-400"
                    }`}
                  >
                    {data.summary.recommendPercent}%
                  </span>
                  {/* Группа центрирована в блоке, но строки текста выровнены по левому краю */}
                  <div className="text-left text-sm leading-tight text-gray-600">
                    <p className="font-semibold text-gray-900">
                      {data.summary.recommendPercent}% рекомендуют
                    </p>
                    <p className="text-xs text-gray-500">
                      {data.summary.recommendCount}{" "}
                      {pluralize(
                        data.summary.recommendCount,
                        "рекомендация",
                        "рекомендации",
                        "рекомендаций",
                      )}
                    </p>
                  </div>
                </div>
                <Link
                  href={`/?account=review&item=${productId}`}
                  className="inline-flex h-10 items-center rounded-full bg-[#CC0000] px-5 text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
                >
                  Написать отзыв
                </Link>
              </div>
            </div>

            {photoGallery.length > 0 ? (
              <div className="mt-5 border-t border-gray-100 pt-4">
                <p className="text-sm font-semibold text-gray-900">Отзывы с фото</p>
                <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                  {photoGallery.map((photo, index) => (
                    <a
                      key={`${photo}-${index}`}
                      href={photo}
                      target="_blank"
                      rel="noreferrer"
                      className="relative size-20 shrink-0 overflow-hidden rounded-md border border-gray-200"
                      title="Открыть фото"
                    >
                      <Image
                        src={photo}
                        alt="Фото из отзыва"
                        fill
                        sizes="80px"
                        unoptimized
                        className="object-cover"
                      />
                    </a>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* Сортировка и фильтр */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <SortDropdown
                value={sortMode}
                onChange={(mode) => {
                  setSortMode(mode);
                  setVisibleCount(REVIEWS_STEP);
                }}
              />
              <RatingsDropdown
                value={ratingFilter}
                onChange={(ratings) => {
                  setRatingFilter(ratings);
                  setVisibleCount(REVIEWS_STEP);
                }}
              />
              <div className="flex flex-col gap-1.5">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={withPhotos}
                    onChange={() => {
                      setWithPhotos((value) => !value);
                      setVisibleCount(REVIEWS_STEP);
                    }}
                  />
                  Только с фото
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={verifiedOnly}
                    onChange={() => {
                      setVerifiedOnly((value) => !value);
                      setVisibleCount(REVIEWS_STEP);
                    }}
                  />
                  Только подтверждённые
                </label>
              </div>
            </div>
            <p className="text-sm text-gray-500">
              {shownReviews.length}{" "}
              {pluralize(shownReviews.length, "отзыв", "отзыва", "отзывов")}
            </p>
          </div>

          {shownReviews.length === 0 ? (
            <p className="mt-4 text-base text-gray-500">
              {ratingFilter.length > 0
                ? "Отзывов с такой оценкой нет."
                : withPhotos
                  ? "С фото отзывов пока нет."
                  : "Отзывов пока нет."}
            </p>
          ) : (
            <ul className="mt-4 space-y-4">
              {shownReviews.slice(0, visibleCount).map((review) => (
                <li
                  key={review.id}
                  className="rounded-xl border border-gray-200 bg-white p-5"
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Stars rating={review.rating} />
                        <span className="text-sm text-gray-500">
                          {new Date(review.createdAt).toLocaleDateString("ru-RU")}
                        </span>
                        <span className="text-sm font-semibold text-emerald-700">
                          Подтверждённая покупка
                        </span>
                      </div>
                      {review.title ? (
                        <p className="mt-2 text-base font-bold text-gray-900">{review.title}</p>
                      ) : null}
                      <p className="mt-1 whitespace-pre-line text-base text-gray-700">
                        {review.text}
                      </p>
                      {review.photos.length > 0 ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {review.photos.map((photo) => (
                            <Image
                              key={photo}
                              src={photo}
                              alt="Фото отзыва"
                              width={96}
                              height={96}
                              unoptimized
                              className="size-24 rounded-md border border-gray-200 object-cover"
                            />
                          ))}
                        </div>
                      ) : null}
                      <p className="mt-2 text-sm text-gray-500">{review.author}</p>
                    </div>

                    {/* Оценка отзыва справа; на узком экране - под текстом */}
                    <div className="flex shrink-0 flex-col gap-2 sm:items-end">
                      <div className="flex flex-wrap items-end gap-4">
                        {/* Надпись строго над иконками: они в одной колонке */}
                        <div className="flex flex-col gap-2">
                          <p className="text-sm text-gray-500">Отзыв был полезен?</p>
                          <div className="flex items-center gap-2">
                            {(
                              [
                                {
                                  helpful: true,
                                  label: "Полезно",
                                  Icon: ThumbsUp,
                                  count: review.helpfulCount,
                                },
                                {
                                  helpful: false,
                                  label: "Не полезно",
                                  Icon: ThumbsDown,
                                  count: review.notHelpfulCount,
                                },
                              ] as const
                            ).map((option) => {
                              const selected =
                                review.myVote === (option.helpful ? "helpful" : "not_helpful");
                              return (
                                <button
                                  key={option.label}
                                  type="button"
                                  aria-label={option.label}
                                  title={option.label}
                                  aria-pressed={selected}
                                  disabled={review.myVote !== null || voteBusy === review.id}
                                  onClick={() => void vote(review, option.helpful)}
                                  className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition-colors disabled:cursor-default ${
                                    selected
                                      ? "border-gray-300 bg-gray-200 text-gray-900"
                                      : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                                  }`}
                                >
                                  <option.Icon className="size-4" aria-hidden="true" />
                                  {option.count}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={review.myReported}
                          onClick={() => {
                            setReportReason("spam");
                            setReporting(review);
                          }}
                          className="h-8 text-sm text-gray-500 underline underline-offset-2 transition-colors hover:text-gray-900 disabled:cursor-default disabled:no-underline disabled:opacity-60"
                        >
                          {review.myReported ? "Жалоба отправлена" : "Пожаловаться"}
                        </button>
                      </div>
                      {notice?.reviewId === review.id ? (
                        <p className="text-sm text-[#CC0000]" role="status">
                          {notice.text}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {shownReviews.length > visibleCount ? (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((count) => count + REVIEWS_STEP)}
                className="h-10 rounded-full border border-gray-300 bg-white px-6 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
              >
                Показать ещё отзывы
              </button>
            </div>
          ) : null}
        </>
      )}
        </div>
      </div>

      <AlertDialog
        open={reporting !== null}
        onOpenChange={(open) => {
          if (!open && !reportBusy) setReporting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Пожаловаться на отзыв?</AlertDialogTitle>
            <AlertDialogDescription>
              Модератор проверит отзыв. Повторно пожаловаться на него будет нельзя.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div>
            <label htmlFor="report-reason" className="text-sm font-semibold text-gray-900">
              Причина
            </label>
            <Select
              value={reportReason}
              onValueChange={(value) => setReportReason(value as ReportReason)}
            >
              <SelectTrigger id="report-reason" className="mt-1 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REPORT_REASONS.map((reason) => (
                  <SelectItem key={reason.value} value={reason.value}>
                    {reason.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reportBusy}>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void sendReport();
              }}
              disabled={reportBusy}
              className="bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              Отправить жалобу
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
