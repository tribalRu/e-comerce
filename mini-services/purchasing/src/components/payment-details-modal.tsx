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
import {
  FloatingInput,
  FloatingSelect,
  type FloatingSelectOption,
} from "@/components/floating-fields";
import {
  EXCHANGE_RATE_SOURCES,
  EXCHANGE_RATE_SOURCE_LABELS,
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
  accountId,
  accountOptions,
  onDateChange,
  onRateChange,
  onSourceChange,
  onAccountChange,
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
  accountId?: string;
  accountOptions?: FloatingSelectOption[];
  onDateChange: (value: string) => void;
  onRateChange: (value: string) => void;
  onSourceChange: (value: string) => void;
  onAccountChange?: (value: string) => void;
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
          {accountOptions && onAccountChange ? (
            <FloatingSelect
              id="order-payment-account"
              label="Платёжный инструмент"
              value={accountId ?? ""}
              onValueChange={onAccountChange}
              options={accountOptions}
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
