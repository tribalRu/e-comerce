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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  EXCHANGE_RATE_SOURCES,
  EXCHANGE_RATE_SOURCE_LABELS,
} from "@/lib/purchase-ui";
import {
  ERROR_BANNER_CLASS,
  OUTLINE_PILL_BUTTON_CLASS,
  RED_PILL_BUTTON_CLASS,
  SELECT_CLASS,
} from "@/lib/ui";
import { cn } from "@/lib/utils";

export function PaymentDetailsModal({
  open,
  onOpenChange,
  currency,
  date,
  rate,
  source,
  onDateChange,
  onRateChange,
  onSourceChange,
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
  onDateChange: (value: string) => void;
  onRateChange: (value: string) => void;
  onSourceChange: (value: string) => void;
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
          <div>
            <Label htmlFor="order-payment-date">Дата</Label>
            <Input
              id="order-payment-date"
              type="date"
              value={date}
              onChange={(event) => onDateChange(event.target.value)}
              className="mt-1.5 h-10 rounded-xl"
            />
          </div>
          <div>
            <Label htmlFor="order-payment-rate">Курс ₽/{code}</Label>
            <Input
              id="order-payment-rate"
              value={rate}
              onChange={(event) => onRateChange(event.target.value)}
              inputMode="decimal"
              placeholder="Например, 92,5"
              className="mt-1.5 h-10 rounded-xl"
            />
          </div>
          <div>
            <Label htmlFor="order-payment-source">Источник курса</Label>
            <select
              id="order-payment-source"
              value={source}
              onChange={(event) => onSourceChange(event.target.value)}
              className={cn(SELECT_CLASS, "mt-1.5 h-10 rounded-xl")}
            >
              {EXCHANGE_RATE_SOURCES.map((value) => (
                <option key={value} value={value}>
                  {EXCHANGE_RATE_SOURCE_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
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
