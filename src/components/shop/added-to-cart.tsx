"use client";

// Боковая выезжающая панель «Добавлено в корзину» в стиле Target:
// появляется справа при добавлении товара — чек-иконка, добавленный товар,
// прогресс бесплатной доставки, итог по корзине и кнопки действий

import Image from "next/image";
import { CheckCircle2, Truck } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { termHeadline } from "@/lib/delivery-term";
import { useDefaultDeliveryInfo } from "./use-delivery-info";
import { FREE_DELIVERY_FROM, formatPrice, pluralize } from "./utils";
import type { CartApi } from "./use-cart";
import type { Product } from "./types";

interface AddedToCartDrawerProps {
  product: Product | null;
  quantity: number;
  cart: CartApi;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onViewCart: () => void;
  /** Прогресс до бесплатной доставки из админки; выключен - прогресса нет */
  deliveryProgressEnabled?: boolean;
}

export function AddedToCartDrawer({
  product,
  quantity,
  cart,
  open,
  onOpenChange,
  onViewCart,
  deliveryProgressEnabled = true,
}: AddedToCartDrawerProps) {
  const left = FREE_DELIVERY_FROM - cart.subtotal;
  // Срок доставки основного адреса - как «Arrives by» в референсе
  const deliveryInfo = useDefaultDeliveryInfo();
  const arrivalTerm = termHeadline("carrier", deliveryInfo);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-md"
      >
        <div className="flex items-center gap-3 border-b border-gray-100 px-4 py-4 pr-12 sm:px-5">
          <span
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#CC0000]"
            aria-hidden="true"
          >
            <CheckCircle2 className="size-5 text-white" />
          </span>
          <SheetTitle className="text-lg font-bold text-gray-900">
            Добавлено в корзину
          </SheetTitle>
        </div>
        <SheetDescription className="sr-only">
          Товар успешно добавлен в корзину
        </SheetDescription>

        {product && (
          <div className="flex gap-4 px-4 py-4 sm:px-5">
            <div className="relative size-24 shrink-0 overflow-hidden rounded-lg bg-[#F7F7F7] ring-1 ring-gray-200/60">
              <Image
                src={product.image}
                alt={product.name}
                fill
                sizes="96px"
                unoptimized
                className="object-contain"
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                {product.brand}
              </p>
              <p className="mt-0.5 line-clamp-2 text-sm font-medium leading-snug text-gray-900">
                {product.name}
              </p>
              <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
                <span
                  className={cn(
                    "text-base font-bold leading-none",
                    product.oldPrice ? "text-[#CC0000]" : "text-gray-900",
                  )}
                >
                  {formatPrice(product.price * quantity)}
                </span>
                {product.oldPrice && (
                  <span className="text-sm text-gray-400 line-through">
                    {formatPrice(product.oldPrice * quantity)}
                  </span>
                )}
              </p>
              <p className="mt-1 text-xs text-gray-500">
                {quantity} {pluralize(quantity, "штука", "штуки", "штук")} ×{" "}
                {formatPrice(product.price)}
              </p>
              <button
                type="button"
                onClick={onViewCart}
                className="mt-1 self-start text-xs text-gray-500 underline underline-offset-2 transition-colors hover:text-[#CC0000]"
              >
                Изменить способ получения в корзине
              </button>
            </div>
          </div>
        )}

        {deliveryProgressEnabled || arrivalTerm ? (
          <div className="border-y border-gray-100 bg-[#FDF4F4] px-4 py-3 sm:px-5">
            {deliveryProgressEnabled ? (
              left > 0 ? (
                <>
                  <p className="text-[13px] text-gray-700">
                    До бесплатной доставки:{" "}
                    <span className="font-bold text-[#CC0000]">{formatPrice(left)}</span>
                  </p>
                  <Progress
                    value={(cart.subtotal / FREE_DELIVERY_FROM) * 100}
                    className="mt-2 h-1.5 bg-white [&>div]:bg-[#CC0000]"
                    aria-label="Прогресс до бесплатной доставки"
                  />
                </>
              ) : (
                <p className="flex items-center gap-2 text-[13px] font-semibold text-emerald-700">
                  <Truck className="size-4 shrink-0" aria-hidden="true" />
                  Доставка бесплатная — поздравляем!
                </p>
              )
            ) : null}
            {arrivalTerm ? (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-600">
                <Truck className="size-3.5 shrink-0 text-[#CC0000]" aria-hidden="true" />
                {arrivalTerm}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-auto space-y-3 px-4 py-4 sm:px-5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-gray-600">
              В корзине{" "}
              <span className="font-bold text-gray-900">
                {cart.count}{" "}
                {pluralize(cart.count, "товар", "товара", "товаров")}
              </span>
            </span>
            <span className="text-base font-bold tabular-nums text-gray-900">
              {formatPrice(cart.subtotal)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-12 w-full rounded-full bg-[#CC0000] text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
          >
            Продолжить покупки
          </button>
          <button
            type="button"
            onClick={onViewCart}
            className="h-11 w-full rounded-full border border-gray-300 bg-white text-sm font-bold text-gray-900 transition-colors hover:bg-gray-50"
          >
            Корзина и оформление
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
