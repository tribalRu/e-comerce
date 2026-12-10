"use client";

// Полная страница корзины (?cart=1): список позиций и липкий итог.
// Шторка корзины остаётся быстрым просмотром; здесь - рабочий экран:
// количество, шиппер, удаление и переход к оформлению (CheckoutDialog).
//
// Промокоды, «отложить на потом», подарочное сообщение и «недавно смотрели»
// сюда не входят: для них нужны отдельные системы (см. решение заказчика).

import Image from "next/image";
import { ShoppingBag, Trash2, Truck } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { QuantityStepper } from "./quantity-stepper";
import { FREE_DELIVERY_FROM, formatPrice, pluralize } from "./utils";
import type { CartApi } from "./use-cart";

export function CartPage({
  cart,
  deliveryProgressEnabled,
  onCheckout,
  onContinue,
}: {
  cart: CartApi;
  /** Полоса до бесплатной доставки (флаг из админки) */
  deliveryProgressEnabled: boolean;
  onCheckout: () => void;
  onContinue: () => void;
}) {
  const left = FREE_DELIVERY_FROM - cart.subtotal;

  return (
    <div className="shop-container pb-10 pt-6 sm:pt-8">
      <h1 className="text-2xl font-extrabold tracking-tight text-gray-900 sm:text-3xl">Корзина</h1>
      <p className="mt-1 text-sm text-gray-500">
        {cart.count > 0
          ? `${cart.count} ${pluralize(cart.count, "товар", "товара", "товаров")}`
          : "Пока пусто"}
      </p>

      <div className="mt-5 grid items-start gap-8 lg:grid-cols-[1fr_360px]">
        <section aria-label="Товары в корзине">
          {cart.items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-gray-300 py-16 text-center">
              <ShoppingBag className="size-12 text-gray-300" aria-hidden="true" />
              <p className="text-lg font-bold text-gray-900">Корзина пуста</p>
              <p className="max-w-xs text-sm text-gray-500">
                Загляните в каталог — там куклы на любой вкус.
              </p>
              <button
                type="button"
                onClick={onContinue}
                className="mt-1 rounded-full bg-[#CC0000] px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
              >
                В каталог
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
              {cart.items.map((item) => (
                <li key={item.id} className="flex gap-4 p-4 sm:p-5">
                  <div className="relative size-24 shrink-0 overflow-hidden rounded-lg bg-[#F7F7F7] ring-1 ring-gray-200/60">
                    <Image
                      src={item.product.image}
                      alt={item.product.name}
                      fill
                      sizes="96px"
                      unoptimized
                      className="object-cover"
                    />
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col">
                    <p className="line-clamp-2 text-sm font-semibold leading-snug text-gray-900">
                      {item.product.name}
                    </p>
                    <p className="mt-0.5 text-xs text-gray-400">
                      {item.product.brand} · {formatPrice(item.product.price)} / шт.
                    </p>

                    {item.product.shipperAvailable ? (
                      <label className="mt-1.5 flex cursor-pointer items-center gap-1.5 text-xs text-gray-600">
                        <input
                          type="checkbox"
                          checked={item.withShipper ?? false}
                          disabled={cart.busy}
                          onChange={(event) => void cart.setShipper(item.id, event.target.checked)}
                          className="size-3.5 accent-[#CC0000]"
                        />
                        В транспортной коробке (+{formatPrice(cart.shipperSurcharge ?? 0)}/шт.)
                      </label>
                    ) : null}

                    <div className="mt-auto flex items-center justify-between gap-3 pt-3">
                      <QuantityStepper
                        size="sm"
                        value={item.quantity}
                        min={1}
                        max={item.product.orderable ? 99 : Math.max(item.product.stock, 1)}
                        disabled={cart.busy}
                        onChange={(value) => void cart.updateQty(item.id, value)}
                        label={`Количество: ${item.product.name}`}
                      />
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-extrabold tabular-nums text-gray-900">
                          {formatPrice(item.product.price * item.quantity)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void cart.removeItem(item.id)}
                          disabled={cart.busy}
                          aria-label={`Удалить: ${item.product.name}`}
                          className="text-gray-400 transition-colors hover:text-[#CC0000] disabled:opacity-50"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="lg:sticky lg:top-24" aria-label="Итог заказа">
          <div className="rounded-xl border border-gray-200 bg-white p-5">
            <p className="text-base font-extrabold text-gray-900">
              Итого: {formatPrice(cart.subtotal)}
            </p>

            {deliveryProgressEnabled ? (
              left > 0 ? (
                <div className="mt-3 rounded-lg bg-[#FDF4F4] px-3 py-2.5">
                  <p className="text-[13px] text-gray-700">
                    До бесплатной доставки:{" "}
                    <span className="font-bold text-[#CC0000]">{formatPrice(left)}</span>
                  </p>
                  <Progress
                    value={(cart.subtotal / FREE_DELIVERY_FROM) * 100}
                    className="mt-2 h-1.5 bg-white [&>div]:bg-[#CC0000]"
                    aria-label="Прогресс до бесплатной доставки"
                  />
                </div>
              ) : (
                <p className="mt-3 flex items-center gap-2 text-[13px] font-semibold text-emerald-700">
                  <Truck className="size-4 shrink-0" aria-hidden="true" />
                  Бесплатная доставка
                </p>
              )
            ) : null}

            <button
              type="button"
              onClick={onCheckout}
              disabled={cart.items.length === 0}
              className="mt-4 h-12 w-full rounded-full bg-[#CC0000] text-sm font-bold text-white transition-colors hover:bg-[#A80000] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Оформить заказ
            </button>

            {/* Разбивка заказа (как Order summary у Amazon/Target) */}
            <div className="mt-4 overflow-hidden rounded-lg border border-gray-200">
              <div className="flex items-center justify-between bg-[#FAFAFA] px-3 py-2 text-sm font-bold text-gray-900">
                <span>Сводка заказа</span>
                <span className="tabular-nums">{formatPrice(cart.subtotal)}</span>
              </div>
              <dl className="space-y-1.5 px-3 py-2.5 text-[13px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-gray-600">Товары ({cart.count})</dt>
                  <dd className="font-semibold text-gray-900">{formatPrice(cart.subtotal)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-gray-600">Доставка</dt>
                  <dd className="font-semibold text-gray-900">
                    {deliveryProgressEnabled && cart.subtotal >= FREE_DELIVERY_FROM ? "Бесплатно" : "по тарифам при оформлении"}
                  </dd>
                </div>
                <div className="flex justify-between gap-3 border-t border-gray-200 pt-1.5 text-sm font-extrabold text-gray-900">
                  <dt>Итого</dt>
                  <dd className="tabular-nums">{formatPrice(cart.subtotal)}</dd>
                </div>
              </dl>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
