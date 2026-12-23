"use client";

// Рейтинг под названием товара: кликабельное значение открывает меню
// с распределением оценок (как на референсе Target). Клик по строке
// прокручивает к отзывам и включает фильтр по этой оценке.

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Stars } from "./stars";
import { pluralize } from "./utils";

interface ReviewSummary {
  rating: number;
  count: number;
  distribution: number[];
}

export function RatingSummaryPopover({
  productId,
  rating,
  reviewsCount,
}: {
  productId: number;
  rating: number;
  reviewsCount: number;
}) {
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = () => {
    if (summary || loading) return;
    setError(false);
    setLoading(true);
    fetch(`/api/products/${productId}/reviews`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((payload: { summary: ReviewSummary }) => setSummary(payload.summary))
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  };

  const scrollToReviews = () => {
    document.getElementById("product-reviews")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const filterByRating = (stars: number) => {
    window.dispatchEvent(new CustomEvent("product-reviews:filter", { detail: stars }));
    scrollToReviews();
    setOpen(false);
  };

  const distribution = summary?.distribution ?? [0, 0, 0, 0, 0];
  const total = summary?.count ?? reviewsCount;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) load();
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
          aria-label="Рейтинг и распределение оценок"
        >
          <Stars rating={rating} />
          <span className="text-sm font-semibold text-gray-800">{rating.toFixed(1)}</span>
          <span className="text-sm text-gray-400" aria-hidden="true">
            ·
          </span>
          <span className="text-sm text-gray-500">
            {reviewsCount} {pluralize(reviewsCount, "отзыв", "отзыва", "отзывов")}
          </span>
          <ChevronDown className="size-4 text-gray-400" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[340px] max-w-[calc(100vw-32px)] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-2xl font-bold leading-none text-gray-900">
            {rating.toFixed(1)}
          </span>
          <Stars rating={Math.round(rating)} />
          <span className="text-sm text-gray-500">
            {reviewsCount} {pluralize(reviewsCount, "оценка", "оценки", "оценок")}
          </span>
        </div>

        {error ? (
          <div className="mt-3 text-sm text-gray-500">
            Не удалось загрузить распределение.{" "}
            <button
              type="button"
              onClick={load}
              className="font-semibold text-[#CC0000] underline underline-offset-2"
            >
              Повторить
            </button>
          </div>
        ) : summary === null ? (
          <p className="mt-3 text-sm text-gray-400">Загружаем…</p>
        ) : (
          <div className="mt-3 space-y-0">
            {[5, 4, 3, 2, 1].map((stars) => {
              const count = distribution[stars - 1] ?? 0;
              const percent = total > 0 ? Math.round((count / total) * 100) : 0;
              return (
                <button
                  key={stars}
                  type="button"
                  onClick={() => filterByRating(stars)}
                  title={`Показать отзывы с оценкой ${stars}`}
                  className="flex w-full items-center gap-2 rounded px-1 text-sm leading-tight text-gray-600 transition-colors hover:bg-gray-50 hover:text-[#CC0000]"
                >
                  <span className="w-16 text-left underline decoration-gray-300 underline-offset-2">
                    {stars} {pluralize(stars, "звезда", "звезды", "звёзд")}
                  </span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
                    <span
                      className="block h-full rounded-full bg-emerald-600"
                      style={{ width: `${percent}%` }}
                    />
                  </span>
                  <span className="w-10 text-right">{percent}%</span>
                </button>
              );
            })}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new CustomEvent("product-reviews:filter", { detail: null }));
            scrollToReviews();
            setOpen(false);
          }}
          className="mt-3 w-full text-center text-sm text-gray-600 underline underline-offset-2 transition-colors hover:text-[#CC0000]"
        >
          Показать все отзывы ({reviewsCount})
        </button>
      </PopoverContent>
    </Popover>
  );
}
