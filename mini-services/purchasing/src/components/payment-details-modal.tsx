"use client";

// Модалка оплаты заказа: дата, курс и источник курса.
// Используется в шапке нового заказа и в карточке заказа.

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FloatingInput, FloatingSelect } from "@/components/floating-fields";
import {
  EXCHANGE_RATE_SOURCES,
  EXCHANGE_RATE_SOURCE_LABELS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
} from "@/lib/purchase-ui";
import {
  ERROR_BANNER_CLASS,
  OUTLINE_PILL_BUTTON_CLASS,
  RED_PILL_BUTTON_CLASS,
} from "@/lib/ui";
import { cn } from "@/lib/utils";

export function PaymentDetailsModal({
  open,
  onOpenChange,
  currency,
  date,
  rate,
  source,
  method,
  onDateChange,
  onRateChange,
  onSourceChange,
  onMethodChange,
  onSubmit,
  saving = false,
  error = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currency: string;
  date: string;
  rate: string;
  source: string;
  method?: string;
  onDateChange: (value: string) => void;
  onRateChange: (value: string) => void;
  onSourceChange: (value: string) => void;
  onMethodChange?: (value: string) => void;
  onSubmit: () => void;
  saving?: boolean;
  error?: string | null;
}) {
  const code = currency.trim().toUpperCase() || "USD";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Оплата заказа</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
          className="grid gap-4"
        >
          {error ? (
            <div role="alert" className={ERROR_BANNER_CLASS}>
              {error}
            </div>
          ) : null}
          <FloatingInput
            id="order-payment-date"
            label="Дата"
            type="date"
            value={date}
            onChange={onDateChange}
          />
          <FloatingInput
            id="order-payment-rate"
            label={`Курс ₽/${code}`}
            value={rate}
            onChange={onRateChange}
            inputMode="decimal"
          />
          <FloatingSelect
            id="order-payment-source"
            label="Источник курса"
            value={source}
            onValueChange={onSourceChange}
            options={EXCHANGE_RATE_SOURCES.map((value) => ({
              value,
              label: EXCHANGE_RATE_SOURCE_LABELS[value],
            }))}
          />
          {method !== undefined && onMethodChange ? (
            <FloatingSelect
              id="order-payment-method"
              label="Способ"
              value={method}
              onValueChange={onMethodChange}
              options={PAYMENT_METHODS.map((value) => ({
                value,
                label: PAYMENT_METHOD_LABELS[value] ?? value,
              }))}
            />
          ) : null}
          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className={cn("h-10 px-4", OUTLINE_PILL_BUTTON_CLASS)}
            >
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className={cn("h-10 px-5", RED_PILL_BUTTON_CLASS)}
            >
              Оплатить
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
