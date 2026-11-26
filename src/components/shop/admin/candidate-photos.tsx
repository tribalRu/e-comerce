"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, ImageOff, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Фото из YouLoveIt (этап 9): кандидаты, собранные при импорте.
 *
 * Уверенное совпадение воркер принимает сам (фото уже в галерее), остальные
 * кандидаты показываются здесь: «Добавить» скачивает полный размер через
 * importer (дедуп по sha256 не даст задвоить), «Скрыть» — отклоняет.
 * Для новых товаров (productId = null) блок не показывается.
 */

export interface CandidateItem {
  id: number;
  pageUrl: string;
  title: string;
  sourceUrl: string;
  score: number;
  status: string;
  source: string;
  preview: string | null;
}

export function CandidatePhotos(props: {
  productId: number | null;
  /** Вызывается после добавления фото — форма перечитывает товар */
  onChosen?: () => void;
}) {
  const { productId, onChosen } = props;
  const [items, setItems] = useState<CandidateItem[] | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    if (productId === null) {
      setItems(null);
      return;
    }

    const controller = new AbortController();
    setItems(null);
    fetch(`/api/importer/candidates?productId=${productId}&status=pending`, {
      signal: controller.signal,
      credentials: "same-origin",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as { items?: CandidateItem[] };
        setItems(body.items ?? []);
      })
      .catch(() => {
        // importer выключен или ошибка сети — блок просто не показывается
        setItems([]);
      });

    return () => controller.abort();
  }, [productId]);

  const decide = useCallback(
    async (candidate: CandidateItem, action: "choose" | "reject") => {
      setBusyId(candidate.id);
      try {
        const response = await fetch(`/api/importer/candidates/${candidate.id}/${action}`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as
            | { error?: { message?: string } }
            | null;
          throw new Error(body?.error?.message ?? `HTTP ${response.status}`);
        }

        setItems((current) =>
          (current ?? []).filter((item) => item.id !== candidate.id),
        );

        if (action === "choose") {
          toast.success("Фото добавлено в галерею товара");
          onChosen?.();
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Не удалось обработать кандидата",
        );
      } finally {
        setBusyId(null);
      }
    },
    [onChosen],
  );

  if (productId === null || items === null || items.length === 0) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Фото из YouLoveIt</CardTitle>
        <CardDescription>
          Кандидаты, собранные при импорте. «Добавить» скачает фото в галерею товара,
          «Скрыть» — уберёт из списка навсегда
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Кандидаты фотографий">
          {items.map((candidate) => (
            <li
              key={candidate.id}
              className="flex flex-col gap-2 rounded-xl border border-gray-200 p-2"
            >
              <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg bg-[#F9F9F9]">
                {candidate.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={candidate.preview}
                    alt={candidate.title}
                    className="size-full object-contain"
                    loading="lazy"
                  />
                ) : (
                  <ImageOff className="size-6 text-gray-300" aria-hidden="true" />
                )}
              </div>
              <p className="line-clamp-2 min-h-8 text-xs text-gray-600" title={candidate.title}>
                {candidate.title}
              </p>
              <div className="flex items-center justify-between gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 rounded-full px-2"
                  disabled={busyId !== null}
                  onClick={() => void decide(candidate, "choose")}
                  aria-label={`Добавить фото: ${candidate.title}`}
                >
                  {busyId === candidate.id ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Check className="size-3.5" aria-hidden="true" />
                  )}
                  Добавить
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 rounded-full px-2"
                  disabled={busyId !== null}
                  onClick={() => void decide(candidate, "reject")}
                  aria-label={`Скрыть фото: ${candidate.title}`}
                >
                  <X className="size-3.5" aria-hidden="true" />
                  Скрыть
                </Button>
              </div>
              <a
                href={candidate.pageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600"
              >
                <ExternalLink className="size-3" aria-hidden="true" />
                Источник
              </a>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
