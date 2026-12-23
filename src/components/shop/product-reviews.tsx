"use client";

// Отзывы товара на витрине: сводка, список с фото и оценка отзывов.
// Данные - GET /api/products/[id]/reviews; пишут отзывы в личном кабинете.
// Оценка отзыва (полезно / не полезно) - один раз и без изменения:
// POST /api/products/[id]/reviews/[reviewId]/vote. Жалоба - .../report.

import { useEffect, useState } from "react";
import Image from "next/image";
import { Star, ThumbsDown, ThumbsUp } from "lucide-react";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type VoteValue = "helpful" | "not_helpful";
type ReportReason = "spam" | "offensive" | "off_topic" | "other";

const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: "spam", label: "Спам или реклама" },
  { value: "offensive", label: "Оскорбления или грубость" },
  { value: "off_topic", label: "Не относится к товару" },
  { value: "other", label: "Другое" },
];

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
            value <= rating ? "fill-amber-400 text-amber-400" : "text-gray-300"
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
  const [voteBusy, setVoteBusy] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ reviewId: number; text: string } | null>(null);
  const [reporting, setReporting] = useState<ReviewItem | null>(null);
  const [reportReason, setReportReason] = useState<ReportReason>("spam");
  const [reportBusy, setReportBusy] = useState(false);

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

  return (
    <section className="shop-container mt-10 sm:mt-14" aria-label="Отзывы покупателей">
      <h2 className="text-xl font-bold tracking-tight text-gray-900 sm:text-2xl">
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
              {data.summary.count}{" "}
              {data.summary.count === 1
                ? "отзыв"
                : data.summary.count < 5
                  ? "отзыва"
                  : "отзывов"}
            </span>
          </div>

          <ul className="mt-5 space-y-4">
            {data.reviews.map((review) => (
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

                  {/* Оценка отзыва справа, как в референсе; на узком экране - под текстом */}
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
        </>
      )}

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
