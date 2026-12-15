"use client";

// Отзывы товара на витрине: сводка и список с фото.
// Данные - GET /api/products/[id]/reviews; пишут отзывы в личном кабинете.

import { useEffect, useState } from "react";
import Image from "next/image";
import { Star } from "lucide-react";

interface ReviewItem {
  id: number;
  rating: number;
  title: string;
  text: string;
  photos: string[];
  createdAt: string;
  author: string;
}

interface ReviewSummary {
  rating: number;
  count: number;
}

function Stars({ rating, size = "size-4" }: { rating: number; size?: string }) {
  return (
    <span className="flex items-center gap-0.5" aria-label={`Оценка ${rating} из 5`}>
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          className={`${size} ${
            value <= rating ? "fill-[#CC0000] text-[#CC0000]" : "text-gray-300"
          }`}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

export function ProductReviews({ productId }: { productId: number }) {
  const [data, setData] = useState<{ summary: ReviewSummary; reviews: ReviewItem[] } | null>(
    null,
  );
  const [error, setError] = useState(false);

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

  return (
    <section className="shop-container mt-10 sm:mt-14" aria-label="Отзывы покупателей">
      <h2 className="text-xl font-extrabold tracking-tight text-gray-900 sm:text-2xl">
        Отзывы покупателей
      </h2>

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
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Stars rating={Math.round(data.summary.rating)} size="size-5" />
            <span className="text-base font-semibold text-gray-800">
              {data.summary.rating.toFixed(1)}
            </span>
            <span className="text-sm text-gray-500">
              {data.summary.count} {data.summary.count === 1 ? "отзыв" : "отзывов"}
            </span>
          </div>

          <ul className="mt-5 space-y-4">
            {data.reviews.map((review) => (
              <li
                key={review.id}
                className="rounded-xl border border-gray-200 bg-white p-5"
              >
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
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
