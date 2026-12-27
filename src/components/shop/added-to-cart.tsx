"use client";

// Боковая панель добавления товара в корзину в два шага, как в референсе:
// 1) выбор способа получения и подтверждение «Добавить в корзину»;
// 2) подтверждение «Добавлено в корзину» - только текущая позиция, бесплатная
//    доставка, кнопки «Продолжить покупки» / «Корзина и оформление» и похожие товары.

import Image from "next/image";
import { useEffect, useState } from "react";
import { CheckCircle2, ChevronLeft, Truck } from "lucide-react";
import { DeliveryLogo } from "./delivery-logo";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { termHeadline } from "@/lib/delivery-term";
import { DeliveryChoice, type DeliveryMethod } from "./delivery-choice";
import { DeliveryTermRows } from "./delivery-terms";
import { InCartQuantity } from "./in-cart-quantity";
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
  // Срок доставки основного адреса - строки «Arrives by» в референсе
  const { deliveryInfo, carrier } = useDefaultDeliveryInfo();
  // Шаг панели: сначала выбор получения, после подтверждения - «Добавлено»
  const [added, setAdded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>("pickup");
  // Похожие товары («С этим покупают») - только на шаге подтверждения
  const [suggested, setSuggested] = useState<Product[]>([]);
  // Позиция уже в корзине: вместо кнопки добавления - капсула с количеством
  const cartItem = product
    ? (cart.items.find((item) => item.product.id === product.id) ?? null)
    : null;
  const inCart = cartItem?.quantity ?? 0;
  const maxQuantity = product?.orderable ? 99 : Math.max(product?.stock ?? 1, 1);

  // Новая позиция или новое открытие - снова шаг выбора: состояние сбрасываем
  // при закрытии панели (обработчик, а не эффект)

  useEffect(() => {
    if (!open || !added) return;
    const controller = new AbortController();
    fetch("/api/products?featured=1&limit=4", { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: Product[] | { products?: Product[] }) =>
        setSuggested((Array.isArray(data) ? data : (data.products ?? [])).slice(0, 4)),
      )
      .catch(() => {});
    return () => controller.abort();
  }, [open, added]);

  const confirmAdd = async () => {
    if (!product) return;
    setBusy(true);
    const ok = await cart.addToCart(product.id, quantity);
    setBusy(false);
    if (ok) setAdded(true);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setAdded(false);
        onOpenChange(next);
      }}
    >
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-md"
      >
        <div className="flex items-center gap-3 border-b border-gray-100 px-4 py-4 pr-12 sm:px-5">
          {added ? (
            // Возврат на предыдущий экран панели (выбор получения)
            <button
              type="button"
              onClick={() => setAdded(false)}
              aria-label="Назад к выбору получения"
              className="flex size-9 shrink-0 items-center justify-center rounded-md border border-gray-300 text-gray-700 transition-colors hover:bg-gray-50"
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
          ) : null}
          {added ? (
            <span
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#CC0000]"
              aria-hidden="true"
            >
              <CheckCircle2 className="size-5 text-white" />
            </span>
          ) : null}
          <SheetTitle className="text-lg font-bold text-gray-900">
            {added ? "Добавлено в корзину" : "Добавить в корзину"}
          </SheetTitle>
        </div>
        <SheetDescription className="sr-only">
          {added ? "Товар успешно добавлен в корзину" : "Выберите способ получения"}
        </SheetDescription>

        {added ? (
          // Способ доставки вверху панели, как в референсе
          <div className="flex items-start gap-2 border-b border-gray-100 px-4 py-3 sm:px-5">
            {deliveryMethod === "pickup" ? (
              <DeliveryLogo kind="pickup" className="mt-0.5 size-4" />
            ) : (
              <Truck className="mt-0.5 size-4 shrink-0 text-[#CC0000]" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-gray-900">
                {deliveryMethod === "pickup" ? "Самовывоз" : "Бесплатная доставка"}
              </p>
              {deliveryMethod === "pickup" ? (
                <p className="text-sm text-emerald-700">
                  {termHeadline("pickup", "")}
                </p>
              ) : (
                <DeliveryTermRows
                  deliveryInfo={deliveryInfo}
                  carrier={carrier || undefined}
                  showUs={Boolean(product?.orderable)}
                  short
                  className="mt-0.5 text-xs text-gray-600"
                />
              )}
            </div>
          </div>
        ) : null}

        {product && (
          <>
            {/* Текущая позиция - не вся корзина */}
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
              </div>
            </div>

            {added ? (
              <>
                {deliveryProgressEnabled ? (
                  <div className="border-y border-gray-100 bg-[#FDF4F4] px-4 py-3 sm:px-5">
                    {left > 0 ? (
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
                        Доставка бесплатная
                      </p>
                    )}
                  </div>
                ) : null}

                <div className="space-y-3 px-4 py-4 sm:px-5">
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

                {suggested.length > 0 ? (
                  <div className="border-t border-gray-100 px-4 py-4 sm:px-5">
                    <h2 className="text-base font-bold text-gray-900">С этим покупают</h2>
                    <ul className="mt-3 grid grid-cols-2 gap-3">
                      {suggested.map((item) => (
                        <li key={item.id} className="flex flex-col items-center text-center">
                          <a
                            href={`/?product=${item.id}`}
                            aria-label={item.name}
                            className="relative mx-auto block aspect-square w-1/2 overflow-hidden rounded-lg bg-[#F7F7F7] ring-1 ring-gray-200/60"
                          >
                            <Image
                              src={item.image}
                              alt=""
                              fill
                              sizes="140px"
                              unoptimized
                              className="object-contain"
                            />
                          </a>
                          <p className="mt-1.5 text-sm font-bold text-gray-900">
                            {formatPrice(item.price)}
                          </p>
                          <p className="line-clamp-2 text-xs text-gray-600">{item.name}</p>
                          <button
                            type="button"
                            disabled={cart.busy}
                            onClick={() => void cart.addToCart(item.id)}
                            className="mt-2 h-8 w-full rounded-full bg-[#CC0000] text-xs font-bold text-white transition-colors hover:bg-[#A80000] disabled:opacity-50"
                          >
                            В корзину
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            ) : (
              <>
                {/* Шаг выбора получения и подтверждения */}
                <div className="border-t border-gray-100 px-4 py-4 sm:px-5">
                  <DeliveryChoice
                    value={deliveryMethod}
                    onChange={setDeliveryMethod}
                    showUsDelivery={Boolean(product?.orderable)}
                  />
                </div>
                <div className="mt-auto space-y-2 border-t border-gray-200 px-4 py-4 sm:px-5">
                  {cartItem ? (
                    // Уже в корзине: количество меняется здесь же, со списком
                    <InCartQuantity
                      cart={cart}
                      itemId={cartItem.id}
                      quantity={inCart}
                      max={maxQuantity}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => void confirmAdd()}
                      disabled={busy || cart.busy}
                      className="h-12 w-full rounded-full bg-[#CC0000] text-sm font-bold text-white transition-colors hover:bg-[#A80000] disabled:opacity-60"
                    >
                      Добавить в корзину
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenChange(false)}
                    className="h-10 w-full rounded-full text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-100"
                  >
                    Отмена
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
