"use client";

// Карточка товара в стиле Target: фото, бейдж, рейтинг, цена, кнопка «В корзину» при ховере

import Image from "next/image";
import { ShoppingCart } from "lucide-react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { normalizeProductSpecs } from "./types";
import { Stars } from "./stars";
import { BADGE_LABELS, formatPrice } from "./utils";
import { effectiveBadge } from "@/lib/product-badges";
import type { Product } from "./types";

const BADGE_STYLES: Record<string, string> = {
  hit: "bg-[#CC0000] text-white",
  new: "bg-emerald-600 text-white",
  sale: "bg-white text-[#CC0000] ring-1 ring-[#CC0000]",
  deal: "bg-gray-900 text-white",
};

interface ProductCardProps {
  product: Product;
  onOpen: (product: Product) => void;
  onAdd: (product: Product) => void;
  /** false — кнопка быстрого добавления скрыта (корзина выключена в админке) */
  canAdd?: boolean;
}

export function ProductCard({ product, onOpen, onAdd, canAdd = true }: ProductCardProps) {
  const router = useRouter();
  const discount = product.oldPrice ? Math.round((1 - product.price / product.oldPrice) * 100) : 0;
  // Линейка бренда для кликабельной ссылки (пустая - показываем бренд)
  // specs в списке приходит JSON-строкой - нормализуем перед чтением линейки
  const lineName = normalizeProductSpecs(product.specs).productLine.trim();
  // Бейдж с учётом таймера «Новинки» (newUntil)
  const badge = effectiveBadge(product);
  const badgeLabel = badge ? BADGE_LABELS[badge] : undefined;

  return (
    <article className="group flex flex-col">
      <div className="relative aspect-square overflow-hidden rounded-xl bg-[#F7F7F7] ring-1 ring-gray-200/70 transition-shadow group-hover:shadow-md">
        <button
          type="button"
          onClick={() => onOpen(product)}
          className="absolute inset-0 size-full cursor-pointer"
          aria-label={`Открыть карточку: ${product.name}`}
        >
          <Image
            src={product.image}
            alt={product.name}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
            unoptimized
            className="object-cover transition-transform duration-300 group-hover:scale-[1.04]"
          />
        </button>

        {badgeLabel && (
          <span
            className={cn(
              "absolute left-2.5 top-2.5 rounded-full px-2.5 py-1 text-[11px] font-bold leading-none shadow-sm",
              BADGE_STYLES[badge as string],
            )}
          >
            {badgeLabel}
          </span>
        )}

        {canAdd && (
          <button
            type="button"
            onClick={() => onAdd(product)}
            className="absolute inset-x-3 bottom-3 hidden h-10 translate-y-2 items-center justify-center gap-2 rounded-full bg-[#CC0000] text-sm font-bold text-white opacity-0 shadow-md transition-all duration-200 hover:bg-[#A80000] focus-visible:translate-y-0 focus-visible:opacity-100 group-hover:translate-y-0 group-hover:opacity-100 md:flex"
          >
            <ShoppingCart className="size-4" aria-hidden="true" />
            В корзину
          </button>
        )}
      </div>

      <div className="mt-2.5 flex flex-1 flex-col items-start">
        {/* Цена первой (как на витрине Target), рядом скидка */}
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span
            className={cn("text-lg font-extrabold leading-none", product.oldPrice ? "text-[#CC0000]" : "text-gray-900")}
          >
            {formatPrice(product.price)}
          </span>
          {product.oldPrice && (
            <>
              <span className="text-sm text-gray-400 line-through">{formatPrice(product.oldPrice)}</span>
              <span className="text-xs font-bold text-[#CC0000]">-{discount}%</span>
            </>
          )}
        </span>
        {/* TODO(акции): строка акции появится здесь, когда будет функционал скидок набора. */}

        <button
          type="button"
          onClick={() => onOpen(product)}
          className="mt-1 flex flex-col items-start text-left"
        >
          <span className="line-clamp-2 text-sm font-medium leading-snug text-gray-900">{product.name}</span>
        </button>

        {/* Линейка: кликабельная ссылка на страницу линии; без неё - бренд */}
        {lineName ? (
          <button
            type="button"
            onClick={() => router.push(`/?line=${encodeURIComponent(lineName)}`)}
            className="mt-0.5 rounded-sm text-xs font-semibold uppercase tracking-wide text-gray-400 transition-colors hover:text-[#CC0000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
          >
            {lineName}
          </button>
        ) : (
          <span className="mt-0.5 text-xs font-semibold uppercase tracking-wide text-gray-400">
            {product.brand}
          </span>
        )}

        <span className="mt-1.5 flex items-center gap-1.5">
          <Stars rating={product.rating} />
          <span className="text-xs text-gray-500">({product.reviewsCount})</span>
        </span>
        {product.orderable && product.stock === 0 ? (
          <span className="mt-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
            Под заказ
          </span>
        ) : null}
        {/* TODO(доставка): прогнозируемый срок доставки появится здесь. */}
      </div>
    </article>
  );
}
