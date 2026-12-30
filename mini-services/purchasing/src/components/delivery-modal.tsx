"use client";

// Модалка отслеживания доставки: прогресс по общей шкале заказа
// (Оформлен → Оплачен → Отправлен → Доставлено) и события с датами.

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CarrierBadge } from "@/components/carrier-badge";
import { orderProgressStepIndex } from "@/components/order-status-progress";
import { formatDate } from "@/lib/admin-theme";
import type { PurchaseOrderView, ShipmentView } from "@/lib/admin-types";
import { carrierTrackingUrl, detectCarrier } from "@/lib/carrier-detection";
import { SHIPMENT_STATUS_CLASSES, SHIPMENT_STATUS_LABELS } from "@/lib/purchase-ui";
import { OUTLINE_PILL_BUTTON_CLASS } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { ExternalLink } from "lucide-react";

const STEPS = ["Оформлен", "Оплачен", "Отправлен", "Доставлено"] as const;

export function DeliveryModal({
  open,
  onOpenChange,
  order,
  shipment,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: PurchaseOrderView;
  shipment: ShipmentView | null;
}) {
  const trackNumber = shipment?.trackNumber.trim() ?? "";
  const carrier =
    (shipment?.carrier ?? "").trim() || (detectCarrier(trackNumber) ?? "");
  const trackingUrl = carrier ? carrierTrackingUrl(carrier, trackNumber) : null;
  const orderedAt = order.orderedAt;
  const paidAt = order.paidAt;
  const sentAt = shipment?.sentAt ?? null;
  const receivedAt = order.receivedAt ?? shipment?.receivedAt ?? null;
  const expectedAt = shipment?.expectedAt ?? null;

  const currentIndex = order.status === "cancelled" ? -1 : orderProgressStepIndex(order.status);
  const steps = [
    { label: STEPS[0], date: orderedAt },
    { label: STEPS[1], date: paidAt },
    { label: STEPS[2], date: sentAt },
    { label: STEPS[3], date: receivedAt },
  ];
  const events = [
    { label: "Заказ оформлен", date: orderedAt },
    { label: "Заказ оплачен", date: paidAt },
    {
      label: trackNumber ? "Отправлен — трек-номер выдан" : "Отправлен",
      date: sentAt,
    },
    { label: "Доставлено", date: receivedAt },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Доставка</DialogTitle>
        </DialogHeader>

        <div className="grid gap-4">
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

          <div className="flex items-start">
            {steps.map((step, index) => {
              const passed = currentIndex >= 0 && index < currentIndex;
              const current = index === currentIndex;
              return (
                <div
                  key={step.label}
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
                    {step.label}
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
                    {step.date ? formatDate(step.date) : "—"}
                  </span>
                </div>
              );
            })}
          </div>

          {order.status === "cancelled" ? (
            <p className="text-sm text-[#A80000]">
              Заказ отменён — шаги не применяются.
            </p>
          ) : null}

          <div className="border-t border-gray-100 dark:border-white/10" />

          <ul className="grid gap-2.5">
            {events.map((event) => {
              const done = Boolean(event.date);
              return (
                <li key={event.label} className="flex items-start gap-3">
                  <span
                    className={cn(
                      "mt-1.5 size-2 shrink-0 rounded-full",
                      done
                        ? "bg-emerald-600 dark:bg-[#4ADE80]"
                        : "bg-gray-300 dark:bg-[#34343A]",
                    )}
                    aria-hidden="true"
                  />
                  <span
                    className={cn(
                      "min-w-0 flex-1 text-sm",
                      done
                        ? "font-medium text-gray-900 dark:text-gray-100"
                        : "text-gray-500 dark:text-gray-400",
                    )}
                  >
                    {event.label}
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-gray-600 dark:text-gray-300">
                    {event.date ? formatDate(event.date) : "—"}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <DialogFooter className="gap-2 pt-2">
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
