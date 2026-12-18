"use client";

// Липкая панель покупки (как на референсе Target PDP): появляется под шапкой,
// когда блок с ценой, количеством и кнопкой «Добавить в корзину» уходит вверх
// при прокрутке, и скрывается, когда блок снова становится виден.
// Слева — миниатюра товара, ссылка на категорию и название (с усечением);
// справа — цена со старой ценой и скидкой и кнопка «В корзину» (количество
// берётся из основного блока покупки).

import Image from "next/image";
import { useLayoutEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { formatPrice } from "./utils";
import type { Product } from "./types";

interface StickyBuyBarProps {
  product: Product;
  visible: boolean;
  /** Добавить в корзину (количество - из основного блока) */
  onAdd: () => void;
  onGoCategory: (slug: string) => void;
}

// Запасная высота шапки: красная полоса + основной бар
const HEADER_HEIGHT = 76;

export function StickyBuyBar({ product, visible, onAdd, onGoCategory }: StickyBuyBarProps) {
  // Шапка меняет высоту от полосы брендов — измеряем её в DOM, а не угадываем
  const [headerHeight, setHeaderHeight] = useState(HEADER_HEIGHT);
  useLayoutEffect(() => {
    const measure = () => {
      const header = document.querySelector("header");
      if (header) setHeaderHeight(Math.round(header.getBoundingClientRect().height));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const discount = product.oldPrice
    ? Math.round((1 - product.price / product.oldPrice) * 100)
    : 0;

  return (
    <div
      role="region"
      aria-label="Панель товара: цена и добавление в корзину"
      aria-hidden={!visible}
      className={cn(
        "fixed inset-x-0 z-40 border-b border-gray-200 bg-white",
        "shadow-[0_6px_16px_rgba(0,0,0,0.08)]",
        "transition-[transform,visibility] duration-300 ease-[cubic-bezier(0.25,0.1,0.25,1)]",
        visible ? "visible translate-y-0" : "invisible -translate-y-full",
      )}
      style={{ top: headerHeight }}
    >
      <div className="shop-container flex h-16 items-center gap-2.5 sm:gap-4">
        {/* Миниатюра товара (как на референсе) */}
        <div className="relative size-12 shrink-0 overflow-hidden rounded-md bg-[#F7F7F7] ring-1 ring-gray-200/70">
          <Image
            src={product.image}
            alt=""
            fill
            sizes="48px"
            unoptimized
            className="object-contain"
          />
        </div>

        {/* Ссылка на категорию + название товара — как «Shop all …» на референсе.
            На мобильных ссылку на категорию скрываем: одна строка названия */}
        <div className="flex min-w-0 flex-1 flex-col justify-center">
          <button
            type="button"
            onClick={() => onGoCategory(product.category.slug)}
            className="hidden max-w-full truncate rounded-sm text-left text-xs font-medium text-gray-500 transition-colors hover:text-[#CC0000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30 sm:block"
          >
            Все товары: {product.category.name}
          </button>
          <p className="truncate text-sm font-bold text-gray-900 sm:mt-0.5 sm:text-[15px]">
            {product.name}
          </p>
        </div>

        {/* Цена со скидкой и кнопка добавления в корзину — справа */}
        <div className="flex shrink-0 items-center gap-2.5 sm:gap-4">
          <div className="text-right">
            <p className="flex flex-wrap items-baseline justify-end gap-x-2">
              <span
                className={cn(
                  "whitespace-nowrap text-[15px] font-extrabold tracking-tight sm:text-lg",
                  product.oldPrice ? "text-[#CC0000]" : "text-gray-900",
                )}
              >
                {formatPrice(product.price)}
              </span>
              {product.oldPrice ? (
                <span className="hidden whitespace-nowrap text-xs text-gray-400 line-through sm:inline">
                  {formatPrice(product.oldPrice)}
                </span>
              ) : null}
            </p>
            {product.oldPrice ? (
              <p className="hidden whitespace-nowrap text-xs text-[#CC0000] sm:block">
                <span className="font-bold">Скидка</span>{" "}
                {formatPrice(product.oldPrice - product.price)} ({discount}%)
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onAdd}
            className="h-10 shrink-0 rounded-full bg-[#CC0000] px-5 text-sm font-bold text-white transition-colors hover:bg-[#A80000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30 focus-visible:ring-offset-2"
          >
            В корзину
          </button>
        </div>
      </div>
    </div>
  );
}
