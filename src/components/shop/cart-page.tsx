"use client";

// Полная страница корзины (?cart=1): список позиций и липкий итог.
// Шторка корзины остаётся быстрым просмотром; здесь - рабочий экран:
// количество, шиппер, удаление и переход к оформлению (CheckoutDialog).
//
// Промокоды, «отложить на потом», подарочное сообщение и «недавно смотрели»
// сюда не входят: для них нужны отдельные системы (см. решение заказчика).

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { ChevronDown, Truck, X } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { QuantityStepper } from "./quantity-stepper";
import { SectionHeader } from "./section-header";
import { FREE_DELIVERY_FROM, PAGE_TITLE_CLASS, formatPrice, pluralize } from "./utils";
import { termHeadline } from "@/lib/delivery-term";
import { cn } from "@/lib/utils";
import { DeliveryTermRows } from "./delivery-terms";
import { DeliveryLogo } from "./delivery-logo";
import { useDefaultDeliveryInfo } from "./use-delivery-info";
import type { CartApi } from "./use-cart";
import { useProductLists } from "./product-lists";
import { ProductCard } from "./product-card";
import type { Product } from "./types";

export function CartPage({
  cart,
  deliveryProgressEnabled,
  onCheckout,
  onContinue,
  initialFulfillment,
}: {
  cart: CartApi;
  /** Полоса до бесплатной доставки (флаг из админки) */
  deliveryProgressEnabled: boolean;
  /** Переход к оформлению с выбранным способом получения */
  onCheckout: (fulfillment: "delivery" | "pickup") => void;
  /** Способ получения, выбранный на странице товара */
  initialFulfillment?: "delivery" | "pickup";
  onContinue: () => void;
}) {
  const left = FREE_DELIVERY_FROM - cart.subtotal;

  // Списки покупателя («Избранное», «Купить позже»): пока локальные,
  // после появления ЛК переедут в аккаунт (см. product-lists).
  // Способ получения - у каждой позиции (как в крупных магазинах):
  // разные способы образуют отдельные группы с собственным оформлением.
  const [deliveries, setDeliveries] = useState<Record<string, "delivery" | "pickup">>({});
  // Разбивка заказа в итоговой колонке сворачивается
  const [summaryOpen, setSummaryOpen] = useState(true);
  // Предоплата по корзине: сумма предоплат товаров (за единицу × количество).
  // Остальное покупатель оплачивает при получении.
  const prepaymentTotal = cart.items.reduce(
    (sum, item) => sum + (item.product.prepaymentAmount ?? 0) * item.quantity,
    0,
  );
  const methodOf = (itemId: string): "delivery" | "pickup" =>
    deliveries[itemId] ?? initialFulfillment ?? "delivery";
  const groups = (["pickup", "delivery"] as const)
    .map((method) => ({
      method,
      items: cart.items.filter((item) => methodOf(item.id) === method),
    }))
    .filter((group) => group.items.length > 0);
  // Вся корзина - самовывоз: доставка бесплатная
  const allPickup = groups.length > 0 && groups.every((group) => group.method === "pickup");

  // Подписи срока под способом получения: доставка - срок адреса по умолчанию,
  // самовывоз - готовность магазина
  const { deliveryInfo, carrier } = useDefaultDeliveryInfo();
  const pickupTerm = termHeadline("pickup", "");
  const lists = useProductLists();
  const [allProducts, setAllProducts] = useState<Product[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/products?limit=500", { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: Product[] | { products?: Product[] }) =>
        setAllProducts(Array.isArray(data) ? data : (data.products ?? [])),
      )
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const laterProducts = useMemo(
    () => (allProducts ?? []).filter((product) => lists.laterIds.has(product.id)),
    [allProducts, lists.laterIds],
  );
  const favoriteProducts = useMemo(
    () => (allProducts ?? []).filter((product) => lists.favoriteIds.has(product.id)),
    [allProducts, lists.favoriteIds],
  );
  // Рекомендации для пустой корзины (как «Based on your recent browsing»):
  // хиты продаж, а если их нет - просто первые товары каталога
  const recommendedProducts = useMemo(() => {
    const list = allProducts ?? [];
    const featured = list.filter((product) => product.featured);
    return (featured.length > 0 ? featured : list).slice(0, 10);
  }, [allProducts]);

  /** Из корзины в «Купить позже»: сначала запоминаем, потом убираем позицию. */
  const saveForLater = async (productId: number, itemId: string) => {
    if (!lists.laterIds.has(productId)) lists.toggle("later", productId);
    await cart.removeItem(itemId);
  };

  return (
    <div className="shop-container pb-10 pt-3 sm:pt-4">
      <h1 className={PAGE_TITLE_CLASS}>Корзина</h1>

      {cart.items.length === 0 ? (
        <>
          {/* Пустая корзина как в референсе: промо-баннер и рекомендации */}
          <section className="mt-5 overflow-hidden rounded-2xl bg-gradient-to-br from-[#CC0000] to-[#8A0000] px-6 py-10 text-center text-white sm:py-14">
            <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
              Ваша корзина ждёт
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-white/90 sm:text-base">
              Найдите идеальную куклу — от первых пупсов до коллекционного фарфора.
            </p>
            <button
              type="button"
              onClick={onContinue}
              className="mt-5 h-11 rounded-full bg-white px-8 text-sm font-bold text-[#CC0000] transition-colors hover:bg-white/90"
            >
              Начать покупки
            </button>
          </section>

          {recommendedProducts.length > 0 ? (
            <section className="mt-8" aria-label="Хиты продаж">
              <SectionHeader
                title="Хиты продаж"
                subtitle="Любимцы покупателей — проверены тысячами маленьких хозяек"
              />
              <div className="thin-scrollbar mt-4 flex snap-x gap-3 overflow-x-auto pb-1 sm:gap-4">
                {recommendedProducts.map((product) => (
                  <div key={product.id} className="w-[220px] shrink-0 snap-start sm:w-[242px]">
                    <ProductCard
                      product={product}
                      onOpen={() => {
                        window.location.href = `/?product=${product.id}`;
                      }}
                      onAdd={(item) => void cart.addToCart(item.id)}
                    />
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : (
        <div className="mt-5 grid items-start gap-8 lg:grid-cols-[1fr_360px]">
          <section aria-label="Товары в корзине">
            <>
                                      {groups.map((group) => (
                <div key={group.method} className="rounded-xl border border-gray-200 bg-white">
                  <div className="flex items-center gap-2 border-b border-gray-100 px-4 py-3 text-sm font-bold text-gray-900">
                    {group.method === "pickup" ? (
                      <DeliveryLogo kind="pickup" className="size-5" />
                    ) : (
                      <Truck className="size-4 text-[#CC0000]" aria-hidden="true" />
                    )}
                    {group.method === "pickup" ? "Самовывоз" : "Доставка"}
                  </div>
                  <ul className="divide-y divide-gray-100">
              {group.items.map((item) => (
                                <li key={item.id} className="relative flex gap-4 p-4 sm:p-5">
                  <button
                    type="button"
                    onClick={() => void cart.removeItem(item.id)}
                    disabled={cart.busy}
                    aria-label={`Удалить: ${item.product.name}`}
                    className="absolute right-2 top-2 rounded-full p-1.5 text-gray-500 transition-colors hover:bg-gray-100 hover:text-[#CC0000] disabled:opacity-50"
                  >
                    <X className="size-5" aria-hidden="true" />
                  </button>
                  {/* Фото целиком, как на странице товара - без обрезки */}
                  <div className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-[#F7F7F7] ring-1 ring-gray-200/60 sm:size-24">
                    <Image
                      src={item.product.image}
                      alt={item.product.name}
                      fill
                      sizes="96px"
                      unoptimized
                      className="object-contain"
                    />
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex items-start justify-between gap-3">
                    <a
                      href={`/?product=${item.product.id}`}
                      className="line-clamp-2 text-sm font-semibold leading-snug text-gray-900 transition-colors hover:text-[#CC0000]"
                    >
                      {item.product.name}
                    </a>
                    </div>

                    {item.product.shipperAvailable ? (
                      <label className="mt-1 flex cursor-pointer items-center gap-1.5 text-xs text-gray-600">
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

                    {/* Количество и «Купить позже» - одной строкой, как в референсе */}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <QuantityStepper
                        size="sm"
                        value={item.quantity}
                        min={1}
                        max={item.product.orderable ? 99 : Math.max(item.product.stock, 1)}
                        disabled={cart.busy}
                        onChange={(value) => void cart.updateQty(item.id, value)}
                        label={`Количество: ${item.product.name}`}
                      />
                      <button
                        type="button"
                        onClick={() => void saveForLater(item.product.id, item.id)}
                        disabled={cart.busy}
                        className="h-8 rounded-full border border-gray-300 px-3 text-sm font-semibold text-gray-700 transition-colors hover:border-gray-400 hover:bg-gray-50 disabled:opacity-50"
                      >
                        Купить позже
                      </button>
                    </div>

                    {/* Способ получения - рядом с ценой (на узком экране под ней) */}
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs sm:hidden">
                      <label className="flex cursor-pointer items-start gap-1.5">
                        <input
                          type="radio"
                          name={`fulfillment-${item.id}`}
                          checked={methodOf(item.id) === "delivery"}
                          onChange={() => setDeliveries((prev) => ({ ...prev, [item.id]: "delivery" }))}
                          className="mt-0.5 accent-[#CC0000]"
                        />
                        <span>
                          <span className="flex items-center gap-1 font-semibold text-gray-900">
                            <Truck className="size-3.5 text-[#CC0000]" aria-hidden="true" />
                            Доставка
                          </span>
                          <DeliveryTermRows
                            deliveryInfo={deliveryInfo}
                            carrier={carrier || undefined}
                            showUs={item.product.orderable}
                            short
                            className="mt-0.5 text-xs"
                          />
                        </span>
                      </label>
                      <label className="flex cursor-pointer items-start gap-1.5">
                        <input
                          type="radio"
                          name={`fulfillment-${item.id}`}
                          checked={methodOf(item.id) === "pickup"}
                          onChange={() => setDeliveries((prev) => ({ ...prev, [item.id]: "pickup" }))}
                          className="mt-0.5 accent-[#CC0000]"
                        />
                        <span>
                          <span className="flex items-center gap-1 font-semibold text-gray-900">
                            <DeliveryLogo kind="pickup" className="size-4" />
                            Самовывоз
                          </span>
                          <span className="block text-emerald-600">{pickupTerm}</span>
                        </span>
                      </label>
                    </div>
                  </div>

                  {/* Средняя колонка референса: способы получения */}
                  <div className="hidden w-44 shrink-0 flex-col gap-2 text-xs sm:flex">
                    <label className="flex cursor-pointer items-start gap-2">
                      <input
                        type="radio"
                        name={`fulfillment-${item.id}`}
                        checked={methodOf(item.id) === "delivery"}
                        onChange={() => setDeliveries((prev) => ({ ...prev, [item.id]: "delivery" }))}
                        className="mt-0.5 accent-[#CC0000]"
                      />
                      <span>
                        <span className="flex items-center gap-1 font-semibold text-gray-900">
                          <Truck className="size-3.5 text-[#CC0000]" aria-hidden="true" />
                          Доставка
                        </span>
                        <DeliveryTermRows
                          deliveryInfo={deliveryInfo}
                          carrier={carrier || undefined}
                          showUs={item.product.orderable}
                          short
                          className="mt-0.5 text-xs"
                        />
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2">
                      <input
                        type="radio"
                        name={`fulfillment-${item.id}`}
                        checked={methodOf(item.id) === "pickup"}
                        onChange={() => setDeliveries((prev) => ({ ...prev, [item.id]: "pickup" }))}
                        className="mt-0.5 accent-[#CC0000]"
                      />
                      <span>
                        <span className="flex items-center gap-1 font-semibold text-gray-900">
                          <DeliveryLogo kind="pickup" className="size-4" />
                          Самовывоз
                        </span>
                        <span className="block text-emerald-600">{pickupTerm}</span>
                      </span>
                    </label>
                  </div>

                  {/* Правая колонка: цена и старая цена со скидкой */}
                  <div className="flex w-24 shrink-0 flex-col items-end pr-7 text-right sm:w-28">
                    <span className="text-sm font-bold tabular-nums text-gray-900">
                      {formatPrice(item.product.price * item.quantity)}
                    </span>
                    {item.product.oldPrice ? (
                      <>
                        <span className="text-xs text-gray-400 line-through">
                          {formatPrice(item.product.oldPrice * item.quantity)}
                        </span>
                        <span className="text-xs font-bold text-[#CC0000]">
                          -{Math.round((1 - item.product.price / item.product.oldPrice) * 100)}%
                        </span>
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
                              </ul>
                  {/* «Подвал» - только когда способы получения разные: у группы своё оформление */}
                  {groups.length > 1 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-3">
                      <p className="text-xs text-gray-500">
                        {group.items.length}{" "}
                        {pluralize(group.items.length, "товар", "товара", "товаров")} ·{" "}
                        {group.method === "pickup" ? "Самовывоз" : "Доставка"}
                      </p>
                      <button
                        type="button"
                        onClick={() => onCheckout(group.method)}
                        className="h-8 rounded-full bg-[#CC0000] px-4 text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
                      >
                        Оформить {group.method === "pickup" ? "самовывоз" : "доставку"}
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </>
          </section>

          <aside className="lg:sticky lg:top-24" aria-label="Итог заказа">
          <div className="rounded-xl border border-gray-200 bg-white p-5">
            <p className="text-center text-base font-bold text-gray-900">
              Итого: {formatPrice(cart.subtotal)}
              {cart.count > 0
                ? ` · ${cart.count} ${pluralize(cart.count, "товар", "товара", "товаров")}`
                : ""}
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
              onClick={() => onCheckout(groups[0]?.method ?? "delivery")}
              disabled={cart.items.length === 0}
              className="mt-4 h-12 w-full rounded-full bg-[#CC0000] text-sm font-bold text-white transition-colors hover:bg-[#A80000] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Оформить заказ
            </button>

            {/* Разбивка заказа (как Order summary у Amazon/Target): сворачивается */}
            <div className="mt-4 overflow-hidden rounded-lg border border-gray-200">
              <button
                type="button"
                onClick={() => setSummaryOpen((open) => !open)}
                aria-expanded={summaryOpen}
                className="flex w-full items-center justify-between gap-3 bg-[#FAFAFA] px-3 py-2 text-sm font-bold text-gray-900 transition-colors hover:bg-gray-100"
              >
                <span className="flex flex-col items-start">
                  <span>Сводка заказа</span>
                  <span className="text-xs font-normal text-gray-500">
                    {cart.count} {pluralize(cart.count, "товар", "товара", "товаров")}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{formatPrice(cart.subtotal)}</span>
                  <ChevronDown
                    className={cn(
                      "size-4 shrink-0 text-gray-500 transition-transform",
                      summaryOpen && "rotate-180",
                    )}
                    aria-hidden="true"
                  />
                </span>
              </button>
              {summaryOpen ? (
                <dl className="space-y-1.5 px-3 py-2.5 text-[13px]">
                  <div className="flex justify-between gap-3">
                    <dt className="text-gray-600">Товары ({cart.count})</dt>
                    <dd className="font-semibold text-gray-900">{formatPrice(cart.subtotal)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="flex items-center gap-1.5 text-gray-600">
                      {allPickup ? (
                        <DeliveryLogo kind="pickup" className="size-4" />
                      ) : (
                        <Truck className="size-3.5 text-[#CC0000]" aria-hidden="true" />
                      )}
                      {allPickup ? "Самовывоз" : "Доставка"}
                    </dt>
                    <dd className="font-semibold text-gray-900">
                      {allPickup || (deliveryProgressEnabled && cart.subtotal >= FREE_DELIVERY_FROM)
                        ? "Бесплатно"
                        : "по тарифам при оформлении"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 border-t border-gray-200 pt-1.5 text-sm font-bold text-gray-900">
                    <dt>Итого</dt>
                    <dd className="tabular-nums">{formatPrice(cart.subtotal)}</dd>
                  </div>
                  {prepaymentTotal > 0 ? (
                    <>
                      <div className="flex justify-between gap-3">
                        <dt className="text-gray-600">Предоплата</dt>
                        <dd className="font-semibold text-gray-900">
                          {formatPrice(prepaymentTotal)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3 text-xs text-gray-500">
                        <dt>К оплате сейчас</dt>
                        <dd>{formatPrice(prepaymentTotal)}</dd>
                      </div>
                      <div className="flex justify-between gap-3 text-xs text-gray-500">
                        <dt>Доплата при получении</dt>
                        <dd>{formatPrice(Math.max(0, cart.subtotal - prepaymentTotal))}</dd>
                      </div>
                    </>
                  ) : null}
                </dl>
              ) : null}
            </div>
          </div>
        </aside>
        </div>
      )}

      <ListSection
        title="Купить позже"
        products={laterProducts}
        onAdd={(product) => void cart.addToCart(product.id)}
        onRemove={(productId) => lists.remove("later", productId)}
      />
      <ListSection
        title="Избранное"
        products={favoriteProducts}
        onAdd={(product) => void cart.addToCart(product.id)}
        onRemove={(productId) => lists.remove("favorite", productId)}
      />
    </div>
  );
}

/** Секция списка покупателя: карточки товаров с «В корзину» и удалением. */
function ListSection({
  title,
  products,
  onAdd,
  onRemove,
}: {
  title: string;
  products: Product[];
  onAdd: (product: Product) => void;
  onRemove: (productId: number) => void;
}) {
  if (products.length === 0) return null;

  return (
    <section className="mt-8" aria-label={title}>
      <h2 className="text-lg font-bold text-gray-900">
        {title} ({products.length})
      </h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {products.map((product) => (
          <div key={product.id} className="flex flex-col">
            <ProductCard
              product={product}
              onOpen={() => {
                window.location.href = `/?product=${product.id}`;
              }}
              onAdd={onAdd}
            />
            <button
              type="button"
              onClick={() => onRemove(product.id)}
              className="mt-1 self-start text-xs font-semibold text-gray-500 underline-offset-2 transition-colors hover:text-[#CC0000] hover:underline"
            >
              Удалить из списка
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
