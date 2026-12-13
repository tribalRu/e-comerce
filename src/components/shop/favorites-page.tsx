"use client";

// Страница «Избранное» (?favorites=1): товары, отмеченные сердечком.
// Список живёт в общем слое списков (product-lists): у гостя локально,
// после входа - в аккаунте.

import { useEffect, useState } from "react";
import { Heart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProductCard } from "./product-card";
import { useProductLists } from "./product-lists";
import type { Product } from "./types";

export function FavoritesPage({
  onContinue,
  onOpenProduct,
  onAddProduct,
  canAdd,
}: {
  onContinue: () => void;
  onOpenProduct: (product: Product) => void;
  onAddProduct: (product: Product) => void;
  canAdd: boolean;
}) {
  const lists = useProductLists();
  const [products, setProducts] = useState<Product[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/products?limit=500", { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: Product[] | { products?: Product[] }) =>
        setProducts(Array.isArray(data) ? data : (data.products ?? [])),
      )
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const items = (products ?? []).filter((product) => lists.favoriteIds.has(product.id));

  return (
    <div className="shop-container pb-10 pt-6 sm:pt-8">
      <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-gray-900 sm:text-3xl">
        <Heart className="size-6 text-[#CC0000]" aria-hidden="true" />
        Избранное
      </h1>
      <p className="mt-1 text-sm text-gray-500">
        {items.length > 0 ? `${items.length} товаров` : "Пока пусто"}
      </p>

      {products === null ? (
        <p className="mt-6 text-sm text-gray-400">Загружаем…</p>
      ) : items.length === 0 ? (
        <div className="mt-6 flex flex-col items-center gap-3 rounded-xl border border-dashed border-gray-300 py-16 text-center">
          <Heart className="size-12 text-gray-300" aria-hidden="true" />
          <p className="text-lg font-bold text-gray-900">В избранном пусто</p>
          <p className="max-w-xs text-sm text-gray-500">
            Нажмите сердечко на карточке товара — он появится здесь.
          </p>
          <Button
            type="button"
            onClick={onContinue}
            className="mt-1 rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
          >
            В каталог
          </Button>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              onOpen={onOpenProduct}
              onAdd={onAddProduct}
              canAdd={canAdd}
            />
          ))}
        </div>
      )}
    </div>
  );
}
