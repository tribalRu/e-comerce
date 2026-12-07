"use client";

// Лента коллекции на главной: слева картинка (кликабельна, ведёт на страницу
// коллекции), справа карточки товаров коллекции. Карусель только ручная:
// стрелка листает вперёд, автопрокрутки нет.

import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { ProductCard } from "./product-card";
import type { CollectionRibbonItem, Product } from "./types";

interface CollectionRibbonProps {
  ribbon: CollectionRibbonItem;
  onOpenCollection: (slug: string) => void;
  onOpenProduct: (product: Product) => void;
  onAddProduct: (product: Product) => void;
  canAdd: boolean;
}

export function CollectionRibbon({
  ribbon,
  onOpenCollection,
  onOpenProduct,
  onAddProduct,
  canAdd,
}: CollectionRibbonProps) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/products?collection=${encodeURIComponent(ribbon.collectionSlug)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { products?: Product[] } | Product[]) =>
        setProducts(Array.isArray(data) ? data : (data.products ?? [])),
      )
      .catch(() => {});
    return () => controller.abort();
  }, [ribbon.collectionSlug]);

  const scrollNext = () => {
    const element = scrollerRef.current;
    if (!element) return;
    element.scrollBy({ left: element.clientWidth * 0.8, behavior: "smooth" });
  };

  return (
    <section
      aria-label="Лента коллекции"
      className="grid gap-3 sm:grid-cols-[240px_1fr] lg:grid-cols-[320px_1fr]"
    >
      {/* Картинка коллекции: кликабельна целиком + подпись-кнопка */}
      <button
        type="button"
        onClick={() => onOpenCollection(ribbon.collectionSlug)}
        className="group relative min-h-[180px] cursor-pointer overflow-hidden rounded-2xl bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000] sm:min-h-[220px]"
      >
        <img src={ribbon.image} alt="" className="absolute inset-0 size-full object-cover" />
        <span className="absolute inset-x-0 bottom-0 flex justify-center p-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-gray-900 shadow-md transition-colors group-hover:bg-[#CC0000] group-hover:text-white">
            Перейти к коллекции
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </span>
        </span>
      </button>

      {/* Товары коллекции: горизонтальная прокрутка, листание вручную */}
      <div className="relative min-w-0">
        <div
          ref={scrollerRef}
          className="thin-scrollbar flex snap-x gap-3 overflow-x-auto pb-1"
        >
          {products === null ? (
            <p className="py-8 text-sm text-gray-400">Загружаем товары…</p>
          ) : products.length === 0 ? (
            <p className="py-8 text-sm text-gray-400">
              Товары этой коллекции появятся здесь, как только будут добавлены в каталог.
            </p>
          ) : (
            products.map((product) => (
              <div key={product.id} className="w-[160px] shrink-0 snap-start sm:w-[180px]">
                <ProductCard
                  product={product}
                  onOpen={onOpenProduct}
                  onAdd={onAddProduct}
                  canAdd={canAdd}
                />
              </div>
            ))
          )}
        </div>

        {products !== null && products.length > 0 && (
          <button
            type="button"
            onClick={scrollNext}
            aria-label="Следующие товары"
            className="absolute right-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-gray-900 shadow-md transition-colors hover:bg-white"
          >
            <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
