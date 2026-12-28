// Единый визуал пластиковой карточки платёжного инструмента.
// Используется в списке «Платежи» и в превью модалки добавления/редактирования.

import type { ReactNode } from "react";
import { PaymentTypeLogo } from "@/components/card-network-logos";
import { formatAmount } from "@/lib/payment-account-ui";
import { cn } from "@/lib/utils";

export interface PaymentInstrumentBalance {
  currency: string;
  amount: number;
}

export function PaymentInstrumentCardVisual({
  name,
  nameHref,
  type,
  typeLabel,
  requisites,
  linkedRequisites,
  comment,
  imageSrc,
  balances,
  isEnabled,
  actions,
  nameMuted = false,
  requisitesMuted = false,
  className,
}: {
  name: string;
  nameHref?: string;
  type: string;
  typeLabel: string;
  requisites: string;
  linkedRequisites?: string;
  comment?: string;
  imageSrc: string;
  balances: PaymentInstrumentBalance[];
  isEnabled: boolean;
  actions?: ReactNode;
  nameMuted?: boolean;
  requisitesMuted?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative aspect-[1.586/1] overflow-hidden rounded-2xl border border-black/20 shadow-lg",
        className,
      )}
    >
      <img
        src={imageSrc}
        alt=""
        draggable={false}
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/25" />

      <div className="relative flex h-full flex-col justify-between p-5 text-white">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {nameHref ? (
              <a
                href={nameHref}
                draggable={false}
                className={cn(
                  "block truncate text-lg font-bold text-white hover:underline",
                  nameMuted && "text-white/40",
                )}
                title="История операций"
              >
                {name}
              </a>
            ) : (
              <p
                className={cn(
                  "truncate text-lg font-bold text-white",
                  nameMuted && "text-white/40",
                )}
              >
                {name}
              </p>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-white/80">
              {type ? (
                <span title={typeLabel} className="inline-flex">
                  <PaymentTypeLogo type={type} className="h-5 w-auto" />
                </span>
              ) : (
                <span>{typeLabel}</span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end">
            <div className="flex h-8 items-center justify-end gap-1">
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold leading-none backdrop-blur-sm",
                  isEnabled ? "bg-emerald-500/25 text-emerald-100" : "bg-white/15 text-white/75",
                )}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    isEnabled ? "bg-emerald-400" : "bg-gray-300",
                  )}
                  aria-hidden="true"
                />
                {isEnabled ? "Активно" : "Отключено"}
              </span>
              {actions}
            </div>

            <div className={cn("flex flex-col items-end gap-1 text-right", actions && "mr-9")}>
              {balances.map((balance) => (
                <span
                  key={balance.currency}
                  className="inline-flex items-baseline gap-1.5 whitespace-nowrap"
                >
                  <span
                    className={cn(
                      "text-base font-bold leading-tight",
                      balance.amount < 0 && "text-red-300",
                    )}
                  >
                    {formatAmount(balance.amount)}
                  </span>
                  <span className="text-xs font-medium text-white/70">{balance.currency}</span>
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-end justify-between gap-3 pb-2">
          <div className="min-w-0">
            {requisites ? (
              <p
                className={cn(
                  "truncate font-mono text-base font-semibold tracking-wide text-white",
                  requisitesMuted && "text-white/50",
                )}
              >
                {requisites}
              </p>
            ) : null}
            {linkedRequisites ? (
              <p className="mt-0.5 truncate font-mono text-sm font-semibold tracking-wide text-white/80">
                {linkedRequisites}
              </p>
            ) : null}
            {comment ? (
              <p className="mt-1 truncate text-xs font-medium text-white/65">{comment}</p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
