"use client";

// Модалка отслеживания трека: прогресс и события только по конкретному
// трек-номеру (события заказа без трека сюда не попадают).

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CarrierBadge } from "@/components/carrier-badge";
import { formatDate, formatDateTime } from "@/lib/admin-theme";
import type { DeliveryEventView, PurchaseOrderView, ShipmentView } from "@/lib/admin-types";
import {
  carrierTrackingUrl,
  detectCarrier,
  normalizeTrackNumber,
} from "@/lib/carrier-detection";
import { SHIPMENT_STATUS_CLASSES, SHIPMENT_STATUS_LABELS } from "@/lib/purchase-ui";
import { ERROR_BANNER_CLASS, OUTLINE_PILL_BUTTON_CLASS } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { ExternalLink, Loader2, RefreshCw } from "lucide-react";

const EVENT_STATUS_LABELS: Record<string, string> = {
  shipped: "Отправлено",
  out_for_delivery: "В пути — доставляется",
  in_transit: "В пути",
  delivered: "Доставлено",
  exception: "Задержка",
  returned: "Возврат",
};

const EVENT_DOT_CLASSES: Record<string, string> = {
  shipped: "bg-sky-500",
  out_for_delivery: "bg-amber-500",
  in_transit: "bg-sky-500",
  delivered: "bg-emerald-600 dark:bg-[#4ADE80]",
  exception: "bg-amber-600",
  returned: "bg-[#CC0000]",
};

const TRACK_STEPS = ["Отправлен", "В пути", "Доставлено"] as const;

interface MailSyncResponse {
  configured?: boolean;
  applied?: number;
  error?: string;
}

function sortByDate(events: DeliveryEventView[]): DeliveryEventView[] {
  return [...events].sort(
    (a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime(),
  );
}

export function DeliveryModal({
  open,
  onOpenChange,
  order,
  shipment,
  onRefresh,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: PurchaseOrderView;
  shipment: ShipmentView | null;
  onRefresh: () => Promise<void>;
}) {
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const autoSyncKey = useRef<string | null>(null);

  const trackNumber = shipment?.trackNumber.trim() ?? "";
  const normalizedTrack = normalizeTrackNumber(trackNumber);
  const carrier =
    (shipment?.carrier ?? "").trim() || (detectCarrier(trackNumber) ?? "");
  const trackingUrl = carrier ? carrierTrackingUrl(carrier, trackNumber) : null;
  const expectedAt = shipment?.expectedAt ?? null;

  // События этого трека + события заказа без трека (письма «отправлено/
  // доставлено» без номера); события других трек-номеров не показываем.
  const trackEvents = sortByDate(
    normalizedTrack
      ? (order.deliveryEvents ?? []).filter((event) => {
          const eventTrack = normalizeTrackNumber(event.trackingNumber);
          return eventTrack === "" || eventTrack === normalizedTrack;
        })
      : [],
  );
  const deliveryEventsList = [...trackEvents].reverse();

  const firstEvent = trackEvents[0] ?? null;
  const transitEvent =
    trackEvents.find(
      (event) => event.status === "in_transit" || event.status === "out_for_delivery",
    ) ?? null;
  const deliveredEvent =
    [...trackEvents].reverse().find((event) => event.status === "delivered") ?? null;

  const currentIndex = deliveredEvent ? 2 : transitEvent ? 1 : firstEvent ? 0 : -1;
  const stepDates = [
    firstEvent?.occurredAt ?? null,
    transitEvent?.occurredAt ?? null,
    deliveredEvent?.occurredAt ?? null,
  ];

  const runSync = useCallback(
    async (force: boolean) => {
      setSyncing(true);
      setSyncError(null);
      const query = force ? "?force=1" : "";
      const [mailResponse, trackResponse] = await Promise.all([
        fetch(`/api/admin/mail/sync${query}`, { method: "POST" }).catch(() => null),
        normalizedTrack
          ? fetch(`/api/admin/orders/${order.id}/track/sync${query}`, {
              method: "POST",
            }).catch(() => null)
          : Promise.resolve(null),
      ]);
      setSyncing(false);
      let applied = 0;
      if (mailResponse) {
        const data = (await mailResponse.json().catch(() => null)) as MailSyncResponse | null;
        if (!mailResponse.ok) {
          setSyncError(data?.error ?? "Не удалось проверить почту");
        } else {
          if (data?.error) setSyncError(data.error);
          applied += data?.applied ?? 0;
        }
      }
      if (trackResponse?.ok) {
        const data = (await trackResponse.json().catch(() => null)) as {
          eventsCount?: number;
        } | null;
        applied += data?.eventsCount ?? 0;
      }
      if (applied > 0) {
        await onRefresh();
      }
    },
    [normalizedTrack, onRefresh, order.id],
  );

  useEffect(() => {
    if (!open) {
      autoSyncKey.current = null;
      setSyncError(null);
      return;
    }
    if (autoSyncKey.current === order.id) return;
    autoSyncKey.current = order.id;
    void runSync(false);
  }, [open, order.id, runSync]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Доставка</DialogTitle>
        </DialogHeader>

        <div className="grid gap-4">
          {syncError ? (
            <div role="alert" className={ERROR_BANNER_CLASS}>
              {syncError}
            </div>
          ) : null}

          <div className="grid gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {carrier ? <CarrierBadge carrier={carrier} /> : null}
              <span className="text-sm font-medium text-gray-900 dark:text-gray-100">
                {carrier || "Трек-номер не указан"}
              </span>
              {shipment ? (
                <span
                  className={cn(
                    "ml-auto inline-flex rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                    SHIPMENT_STATUS_CLASSES[shipment.status] ?? "bg-gray-100 text-gray-600",
                  )}
                >
                  {SHIPMENT_STATUS_LABELS[shipment.status] ?? shipment.status}
                </span>
              ) : null}
            </div>
            {trackNumber ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="break-all font-mono text-sm text-gray-800 dark:text-gray-200">
                  {trackNumber}
                </p>
                {trackingUrl ? (
                  <a
                    href={trackingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-sm font-medium text-[#CC0000] hover:underline dark:text-[#ff6b6b]"
                  >
                    Открыть трекинг
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            ) : null}
            {expectedAt ? (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Ожидаемая доставка: {formatDate(expectedAt)}
              </p>
            ) : null}
          </div>

          {trackNumber ? (
            <div className="flex items-start">
              {TRACK_STEPS.map((label, index) => {
                const passed = currentIndex >= 0 && index < currentIndex;
                const current = index === currentIndex;
                return (
                  <div
                    key={label}
                    className="relative flex min-w-0 flex-1 flex-col items-center gap-1"
                  >
                    {index > 0 ? (
                      <span
                        className={cn(
                          "absolute right-1/2 top-[5px] h-0.5 w-full",
                          index <= currentIndex
                            ? "bg-emerald-600 dark:bg-[#4ADE80]"
                            : "bg-gray-300 dark:bg-[#34343A]",
                        )}
                      />
                    ) : null}
                    <span
                      className={cn(
                        "relative z-[1] box-border size-3 rounded-full border-2",
                        passed &&
                          "border-emerald-600 bg-emerald-600 dark:border-[#4ADE80] dark:bg-[#4ADE80]",
                        current &&
                          "border-amber-600 bg-amber-600 ring-4 ring-amber-600/25 dark:border-[#F5B657] dark:bg-[#F5B657] dark:ring-[#3A2A10]",
                        !passed &&
                          !current &&
                          "border-gray-300 bg-card dark:border-[#34343A]",
                      )}
                    />
                    <span
                      className={cn(
                        "break-words text-center text-xs",
                        current
                          ? "font-bold text-amber-600 dark:text-[#F5B657]"
                          : passed
                            ? "text-gray-900 dark:text-gray-100"
                            : "text-gray-400 dark:text-[#A1A1AA]",
                      )}
                    >
                      {label}
                    </span>
                    <span
                      className={cn(
                        "text-center text-xs",
                        current
                          ? "font-medium text-amber-600 dark:text-[#F5B657]"
                          : passed
                            ? "text-gray-500 dark:text-gray-300"
                            : "text-gray-400 dark:text-gray-500",
                      )}
                    >
                      {stepDates[index] ? formatDate(stepDates[index]) : "—"}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : null}

          <div className="border-t border-gray-100 dark:border-white/10" />

          <div className="grid gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                События по треку
              </h3>
              <span className="text-xs text-gray-500 dark:text-gray-400">
                письма магазинов и перевозчик
              </span>
            </div>
            {!trackNumber ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Сначала укажите трек-номер.
              </p>
            ) : deliveryEventsList.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {syncing
                  ? "Проверяем почту…"
                  : "Событий по этому треку пока нет. Нажмите «Обновить», чтобы проверить почту."}
              </p>
            ) : (
              <ul className="grid max-h-72 gap-3 overflow-y-auto pr-1">
                {deliveryEventsList.map((event) => (
                  <li key={event.id} className="flex items-start gap-3">
                    <span
                      className={cn(
                        "mt-1.5 size-2 shrink-0 rounded-full",
                        EVENT_DOT_CLASSES[event.status] ?? "bg-gray-400",
                      )}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        {EVENT_STATUS_LABELS[event.status] ?? event.status}
                      </p>
                      {event.description ? (
                        <p className="mt-0.5 break-words text-xs text-gray-500 dark:text-gray-400">
                          {event.description}
                        </p>
                      ) : null}
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-gray-600 dark:text-gray-300">
                      {formatDateTime(event.occurredAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={syncing}
            onClick={() => void runSync(true)}
            className={cn("h-10 px-4", OUTLINE_PILL_BUTTON_CLASS)}
          >
            {syncing ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="size-4" aria-hidden="true" />
            )}
            Обновить
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className={cn("h-10 px-4", OUTLINE_PILL_BUTTON_CLASS)}
          >
            Закрыть
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
