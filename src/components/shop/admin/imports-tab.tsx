"use client";

// Вкладка «Импорт» админ-панели: форма до 5 ссылок и список импортов.
// Компонент монтируется только когда вкладка открыта (Radix TabsContent без
// forceMount), поэтому скрытая вкладка не делает запросов к importer'у.
// Поллинг списка идёт только пока есть pending/processing; при скрытой
// вкладке запросы не отправляются, а пауза при ошибках растёт до 15 секунд.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { pluralize } from "../utils";
import type { CreateImportResponse, ImportDetails, ImportSummary } from "../types";
import {
  formatImportDate,
  importItemStatusClasses,
  importItemStatusLabel,
  importKindLabel,
  importSourceLabel,
  importStatusClasses,
  importStatusLabel,
  isImportActive,
  photoSourceLabel,
  safeHttpUrl,
  shortenUrl,
} from "./import-status";

const MAX_URLS = 5;
const LIST_LIMIT = 20;
const BASE_POLL_DELAY = 2_000;
const MAX_POLL_DELAY = 15_000;

interface ImportsTabProps {
  /** Открыть товар в существующей форме (/?admin=1&edit=<id>) */
  onOpenProduct: (productId: number) => void;
  /** Импорт завершился — списку товаров стоит перечитаться */
  onImportsSettled?: () => void;
}

/** Ошибки двух форм: {error:{message,details}} у прокси importer'а и {error:"строка"} у гвардов авторизации. */
interface ApiErrorBody {
  error?: string | {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

class ApiError extends Error {
  readonly status: number;
  readonly details: string[];

  constructor(status: number, message: string, details: string[] = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

function apiErrorMessage(body: ApiErrorBody | null): string | null {
  if (typeof body?.error === "string") return body.error;
  return body?.error?.message ?? null;
}

function errorDetails(body: ApiErrorBody | null): string[] {
  const details = typeof body?.error === "string" ? undefined : body?.error?.details;
  return Array.isArray(details)
    ? details.filter((item): item is string => typeof item === "string")
    : [];
}

async function requestJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    signal,
    cache: "no-store",
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(
      response.status,
      apiErrorMessage(body) ?? "Не удалось выполнить запрос",
      errorDetails(body),
    );
  }

  return (await response.json()) as T;
}

/** Разбор textarea: trim, пустые строки, дубликаты и проверка http/https */
function parseUrls(text: string): { urls: string[] } | { error: string } {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const urls: string[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    // Без схемы браузерный адрес всё равно понятен: www.amazon.com/... -
    // подставляем https://, но сохраняем именно распознанный URL.
    const candidate = /^https?:\/\//i.test(line) ? line : `https://${line}`;
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      return { error: `Некорректная ссылка: ${line}` };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { error: `Поддерживаются только ссылки http/https: ${line}` };
    }
    const normalized = candidate;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    urls.push(normalized);
  }

  if (urls.length === 0) {
    return { error: "Вставьте хотя бы одну ссылку" };
  }
  if (urls.length > MAX_URLS) {
    return { error: `За один раз можно импортировать не больше ${MAX_URLS} ссылок` };
  }

  return { urls };
}

function pluralItems(count: number): string {
  return `${count} ${pluralize(count, "элемент", "элемента", "элементов")}`;
}

/** Прогресс активного импорта: сколько элементов уже обработано. */
function importProgress(item: ImportSummary): string {
  if (item.status === "pending") return "в очереди…";
  const counts = item.counts ?? {};
  const done = ["created", "skipped", "updated", "failed"].reduce(
    (sum, key) => sum + (counts[key] ?? 0),
    0,
  );
  return item.totalItems > 0 ? `обработано ${done} из ${item.totalItems}` : "обрабатывается…";
}

export function ImportsTab({ onOpenProduct, onImportsSettled }: ImportsTabProps) {
  const { toast } = useToast();
  const [urlsText, setUrlsText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [imports, setImports] = useState<ImportSummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  const [details, setDetails] = useState<Record<number, ImportDetails>>({});
  const [detailsErrors, setDetailsErrors] = useState<Record<number, string>>({});
  const [detailsLoading, setDetailsLoading] = useState<Set<number>>(() => new Set());

  const expandedRef = useRef(expanded);
  const hadActiveRef = useRef(false);
  const detailsAbortRef = useRef(new Map<number, AbortController>());
  const statusesRef = useRef(new Map<number, string>());
  const settledRef = useRef(onImportsSettled);

  useEffect(() => {
    expandedRef.current = expanded;
  }, [expanded]);

  useEffect(() => {
    settledRef.current = onImportsSettled;
  }, [onImportsSettled]);

  // Незавершённые запросы деталей отменяем при размонтировании.
  useEffect(() => {
    const controllers = detailsAbortRef.current;
    return () => {
      for (const controller of controllers.values()) controller.abort();
      controllers.clear();
    };
  }, []);

  const loadImports = useCallback(async (signal: AbortSignal): Promise<ImportSummary[] | null> => {
    try {
      const data = await requestJson<{ imports?: ImportSummary[] }>(
        `/api/importer/imports?limit=${LIST_LIMIT}`,
        signal,
      );
      if (signal.aborted) return null;

      const list = Array.isArray(data.imports) ? data.imports : [];
      setImports(list);
      setListError(null);
      setUnavailable(false);

      const hasActive = list.some((item) => isImportActive(item.status));
      if (hadActiveRef.current && !hasActive) {
        settledRef.current?.();
      }
      hadActiveRef.current = hasActive;

      return list;
    } catch (error) {
      if (signal.aborted) return null;
      const apiError = error instanceof ApiError ? error : null;
      setListError(apiError?.message ?? "Не удалось загрузить импорты");
      setUnavailable(apiError?.status === 503);
      return null;
    }
  }, []);

  const loadDetails = useCallback(async (importId: number) => {
    // Свой контроллер на каждый импорт: остановка polling-цикла не должна
    // прерывать последнюю догрузку деталей, иначе финальные статусы
    // элементов остаются устаревшими.
    detailsAbortRef.current.get(importId)?.abort();
    const controller = new AbortController();
    detailsAbortRef.current.set(importId, controller);

    setDetailsLoading((prev) => {
      const next = new Set(prev);
      next.add(importId);
      return next;
    });
    try {
      const data = await requestJson<ImportDetails>(
        `/api/importer/imports/${importId}`,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setDetails((prev) => ({ ...prev, [importId]: data }));
      setDetailsErrors((prev) => {
        if (!(importId in prev)) return prev;
        const next = { ...prev };
        delete next[importId];
        return next;
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      const apiError = error instanceof ApiError ? error : null;
      setDetailsErrors((prev) => ({
        ...prev,
        [importId]: apiError?.message ?? "Не удалось загрузить детали импорта",
      }));
    } finally {
      if (!controller.signal.aborted) {
        setDetailsLoading((prev) => {
          if (!prev.has(importId)) return prev;
          const next = new Set(prev);
          next.delete(importId);
          return next;
        });
      }
    }
  }, []);

  // Первичная загрузка списка при открытии вкладки
  useEffect(() => {
    const controller = new AbortController();
    void loadImports(controller.signal);
    return () => controller.abort();
  }, [loadImports]);

  const activeKey =
    imports
      ?.filter((item) => isImportActive(item.status))
      .map((item) => `${item.id}:${item.status}`)
      .join(",") ?? "";

  // Поллинг активных импортов: 2 с, без запросов при скрытой вкладке,
  // экспоненциальная пауза до 15 с при ошибках, остановка на терминальных.
  useEffect(() => {
    if (!activeKey) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    let delay = BASE_POLL_DELAY;

    const schedule = (ms: number) => {
      timer = setTimeout(() => void tick(), ms);
    };

    const tick = async () => {
      if (cancelled) return;

      if (document.visibilityState === "hidden") {
        // Скрытая вкладка: сервер не опрашиваем, только ждём возвращения
        schedule(BASE_POLL_DELAY);
        return;
      }

      controller = new AbortController();
      const current = controller;
      const list = await loadImports(current.signal);
      if (cancelled) return;

      if (list === null) {
        delay = Math.min(delay * 2, MAX_POLL_DELAY);
      } else {
        delay = BASE_POLL_DELAY;
        const toRefresh = list.filter((item) => expandedRef.current.has(item.id));
        for (const item of toRefresh) {
          if (cancelled) return;
          await loadDetails(item.id);
          if (cancelled) return;
        }
      }

      if (!cancelled) schedule(delay);
    };

    schedule(BASE_POLL_DELAY);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      controller?.abort();
    };
  }, [activeKey, loadImports, loadDetails]);

  // Статус импорта сменился (например, processing → completed): список уже
  // актуален, а детали могли устареть — перезапрашиваем их для раскрытых
  // импортов. Проверка по смене статуса, а не по каждому ответу списка,
  // чтобы не делать лишние запросы.
  useEffect(() => {
    if (!imports) return;

    const previous = statusesRef.current;
    const next = new Map<number, string>();
    let statusChanged = false;

    for (const item of imports) {
      next.set(item.id, item.status);
      const before = previous.get(item.id);
      if (before !== undefined && before !== item.status) statusChanged = true;
    }

    statusesRef.current = next;
    if (!statusChanged) return;

    for (const item of imports) {
      if (!expandedRef.current.has(item.id)) continue;
      void loadDetails(item.id);
    }
  }, [imports, loadDetails]);

  const toggleExpanded = (importId: number) => {
    const isOpen = expandedRef.current.has(importId);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(importId)) next.delete(importId);
      else next.add(importId);
      return next;
    });
    if (!isOpen) {
      void loadDetails(importId);
    }
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setFormError(null);

    const parsed = parseUrls(urlsText);
    if ("error" in parsed) {
      setFormError(parsed.error);
      return;
    }

    setSubmitting(true);
    try {
      const controller = new AbortController();
      const response = await fetch("/api/importer/imports", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls: parsed.urls }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as ApiErrorBody | null;
        const message =
          apiErrorMessage(body) ??
          (response.status === 503
            ? "Сервис импорта недоступен"
            : "Не удалось создать импорт");
        const details = errorDetails(body);
        const fullMessage = details.length > 0 ? `${message}: ${details.join("; ")}` : message;
        setFormError(fullMessage);
        toast({
          title:
            response.status === 429
              ? "Слишком часто"
              : response.status === 503
                ? "Сервис импорта недоступен"
                : "Импорт не создан",
          description: fullMessage,
          variant: "destructive",
        });
        return;
      }

      const created = (await response.json()) as CreateImportResponse;
      setUrlsText("");
      toast({
        title: "Импорт создан",
        description: `Поставлено в очередь: ${pluralItems(created.totalItems)}`,
      });

      const listController = new AbortController();
      const list = await loadImports(listController.signal);
      if (list) {
        setExpanded((prev) => new Set(prev).add(created.importId));
        void loadDetails(created.importId);
      }
    } catch {
      const message = "Сервер недоступен — попробуйте ещё раз";
      setFormError(message);
      toast({ title: "Импорт не создан", description: message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const refreshList = () => {
    const controller = new AbortController();
    void loadImports(controller.signal);
  };

  // Ручной ретеншн: importer удаляет завершённые/проваленные импорты сверх
  // лимита хранения и старые сырые ответы скраперов (DELETE /api/importer/imports).
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [cleanupOpen, setCleanupOpen] = useState(false);

  const handleCleanup = async () => {
    if (cleanupBusy) return;
    setCleanupBusy(true);
    try {
      const response = await fetch("/api/importer/imports", { method: "DELETE" });
      const body = (await response.json().catch(() => null)) as
        | { deletedImports?: number; deletedLogs?: number; error?: { message?: string } }
        | null;
      if (!response.ok) {
        toast({
          title: "Не удалось очистить историю",
          description: body?.error?.message ?? "Попробуйте ещё раз",
          variant: "destructive",
        });
        return;
      }
      toast({
        title: "История очищена",
        description: `Удалено импортов: ${body?.deletedImports ?? 0}, сырых файлов: ${body?.deletedLogs ?? 0}`,
      });
      setCleanupOpen(false);
      refreshList();
    } catch {
      toast({ title: "Сервер недоступен — попробуйте ещё раз", variant: "destructive" });
    } finally {
      setCleanupBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
        <h2 className="text-base font-bold text-gray-900">Импорт товаров</h2>
        <p className="mt-1 text-xs leading-snug text-gray-500">
          Вставьте ссылки на страницы товаров — данные и фотографии загрузятся
          в фоне, товары появятся черновиками в разделе «Товары».
        </p>

        <div className="mt-4">
          <Label htmlFor="import-urls">Ссылки на товары, по одной в строке</Label>
          <Textarea
            id="import-urls"
            rows={5}
            value={urlsText}
            onChange={(event) => {
              setUrlsText(event.target.value);
              if (formError) setFormError(null);
            }}
            placeholder={"https://www.amazon.com/dp/B0XXXXXXXX\nhttps://www.walmart.com/ip/..."}
            className="mt-1.5 resize-y font-mono text-xs"
            disabled={submitting}
            aria-describedby="import-urls-hint"
            aria-invalid={formError ? true : undefined}
          />
          <p id="import-urls-hint" className="mt-1.5 text-xs leading-snug text-gray-400">
            До {MAX_URLS} ссылок за раз. Поддерживаются Amazon, Walmart, Target,
            Mattel и YouLoveIt. Пустые строки и дубликаты пропускаются.
          </p>
        </div>

        {formError ? (
          <p role="alert" className="mt-3 rounded-lg bg-[#FCE8E8] px-3 py-2 text-sm text-[#A80000]">
            {formError}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={submitting || urlsText.trim() === ""}
            className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Отправляем…
              </>
            ) : (
              <>
                <Plus className="size-4" aria-hidden="true" />
                Импортировать
              </>
            )}
          </Button>
          <p className="text-xs text-gray-400" aria-live="polite">
            {submitting ? "Создаём импорт…" : `Не более ${MAX_URLS} ссылок за один раз`}
          </p>
        </div>
      </div>

      {unavailable ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span className="font-semibold">Сервис импорта недоступен.</span>
          <span>
            Остальная админка работает. Проверьте, что importer и воркер запущены,
            и обновите список.
          </span>
        </div>
      ) : null}

      <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-gray-900">Последние импорты</h2>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
              disabled={cleanupBusy || imports === null || imports.length === 0}
              onClick={() => setCleanupOpen(true)}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              Очистить историю
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={refreshList}
              className="rounded-full"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Обновить список
            </Button>
          </div>
        </div>

        {listError && !unavailable ? (
          <p role="alert" className="mt-3 rounded-lg bg-[#FCE8E8] px-3 py-2 text-sm text-[#A80000]">
            {listError}
          </p>
        ) : null}

        {imports === null ? (
          <p className="mt-4 text-sm text-gray-500">Загружаем список импортов…</p>
        ) : imports.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-gray-300 py-10 text-center">
            <p className="text-sm font-bold text-gray-900">Импортов пока нет</p>
            <p className="mt-1 text-xs text-gray-500">
              Вставьте ссылки выше — первый импорт появится здесь.
            </p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-gray-100 rounded-lg border border-gray-200">
            {imports.map((item) => {
              const isOpen = expanded.has(item.id);
              const itemDetails = details[item.id];
              const detailsError = detailsErrors[item.id];
              const isLoadingDetails = detailsLoading.has(item.id);

              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => toggleExpanded(item.id)}
                    aria-expanded={isOpen}
                    aria-controls={`import-details-${item.id}`}
                    className="flex w-full flex-wrap items-center gap-2 px-3 py-3 text-left transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
                  >
                    <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700">
                      {importKindLabel(item.kind)}
                    </span>
                    <span className="text-sm font-semibold text-gray-900">#{item.id}</span>
                    <span
                      aria-live="polite"
                      className={cn(
                        "rounded-full px-2.5 py-1 text-xs font-semibold ring-1",
                        importStatusClasses(item.status),
                      )}
                    >
                      {importStatusLabel(item.status)}
                    </span>
                    {isImportActive(item.status) ? (
                      <span
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#CC0000]"
                        aria-live="polite"
                      >
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                        {importProgress(item)}
                      </span>
                    ) : null}
                    <span className="text-xs text-gray-500">{pluralItems(item.totalItems)}</span>
                    <span className="ml-auto text-xs text-gray-400">
                      {formatImportDate(item.createdAt)}
                    </span>
                    <ChevronDown
                      className={cn(
                        "size-4 shrink-0 text-gray-400 transition-transform",
                        isOpen && "rotate-180",
                      )}
                      aria-hidden="true"
                    />
                  </button>

                  {isOpen ? (
                    <div
                      id={`import-details-${item.id}`}
                      className="border-t border-gray-100 bg-[#FAFAFA] px-3 py-3"
                    >
                      {itemDetails?.items?.length ? (
                        <>
                          <p className="text-xs text-gray-500">
                            Создано: {itemDetails.items.filter((i) => i.status === "created").length}
                            {" · "}Обновлено:{" "}
                            {itemDetails.items.filter((i) => i.status === "updated").length}
                            {" · "}Пропущено:{" "}
                            {itemDetails.items.filter((i) => i.status === "skipped").length}
                            {" · "}Ошибки:{" "}
                            {itemDetails.items.filter((i) => i.status === "failed").length}
                          </p>
                          <ul className="mt-2 space-y-2">
                            {itemDetails.items.map((element) => {
                              const href = safeHttpUrl(element.url);
                              const canOpen =
                                element.productId != null &&
                                ["created", "skipped", "updated"].includes(element.status);

                              return (
                                <li
                                  key={element.id}
                                  className="rounded-lg border border-gray-200 bg-white p-3"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={cn(
                                        "rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1",
                                        importItemStatusClasses(element.status),
                                      )}
                                    >
                                      {importItemStatusLabel(element.status)}
                                    </span>
                                    <span className="text-xs text-gray-500">
                                      {importSourceLabel(element.source)}
                                    </span>
                                    {canOpen ? (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => onOpenProduct(element.productId as number)}
                                        className="ml-auto h-7 rounded-full px-2.5 text-xs"
                                      >
                                        <ExternalLink className="size-3.5" aria-hidden="true" />
                                        Открыть товар
                                      </Button>
                                    ) : null}
                                  </div>
                                  {href ? (
                                    <a
                                      href={href}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="mt-1.5 block break-all text-xs text-gray-600 underline decoration-gray-300 underline-offset-2 hover:text-gray-900"
                                      title={element.url}
                                    >
                                      {shortenUrl(element.url)}
                                    </a>
                                  ) : (
                                    <p className="mt-1.5 break-all text-xs text-gray-600">
                                      {shortenUrl(element.url)}
                                    </p>
                                  )}
                                  {element.details ? (
                                    <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-gray-500">
                                      <span className="rounded-full bg-gray-100 px-2 py-0.5">
                                        Фото: {photoSourceLabel(element.details.photoSource)}
                                      </span>
                                      <span className="rounded-full bg-gray-100 px-2 py-0.5">
                                        Описание: {importSourceLabel(element.details.descriptionSource)}
                                      </span>
                                      <span className="rounded-full bg-gray-100 px-2 py-0.5">
                                        {element.details.translationProvider
                                          ? `Перевод: ${element.details.translationProvider}`
                                          : "Перевод: не выполнялся"}
                                      </span>
                                      {element.details.translationWarnings > 0 ? (
                                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">
                                          Проверить значений: {element.details.translationWarnings}
                                        </span>
                                      ) : null}
                                    </p>
                                  ) : null}
                                  {element.details?.originalName ? (
                                    <p className="mt-1 break-words text-[11px] text-gray-500">
                                      Оригинальное название: {element.details.originalName}
                                    </p>
                                  ) : null}
                                  {element.error ? (
                                    <p className="mt-1 text-xs text-[#A80000]">{element.error}</p>
                                  ) : null}
                                </li>
                              );
                            })}
                          </ul>
                        </>
                      ) : detailsError ? (
                        <p role="alert" className="text-xs text-[#A80000]">
                          {detailsError}
                        </p>
                      ) : isLoadingDetails || !itemDetails ? (
                        <p className="flex items-center gap-2 text-xs text-gray-500">
                          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                          Загружаем детали…
                        </p>
                      ) : (
                        <p className="text-xs text-gray-500">Элементов нет</p>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <AlertDialog open={cleanupOpen} onOpenChange={setCleanupOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Очистить историю импортов?</AlertDialogTitle>
            <AlertDialogDescription>
              Будут удалены все завершённые и проваленные импорты, кроме
              последних 200 (лимит хранения), вместе с их элементами и
              кандидатами фото. Также удалятся сырые ответы скраперов старше
              30 дней. Товары, фото и настройки не затрагиваются. Отменить
              удаление нельзя.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              disabled={cleanupBusy}
              onClick={() => void handleCleanup()}
            >
              {cleanupBusy ? "Очищаем…" : "Очистить"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
