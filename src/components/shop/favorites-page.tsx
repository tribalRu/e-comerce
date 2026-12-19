"use client";

// Страница «Избранное» (?favorites=1): товары, отмеченные сердечком.
// Список живёт в общем слое списков (product-lists): у гостя локально,
// после входа - в аккаунте.

import { useEffect, useState } from "react";
import { Heart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProductCard } from "./product-card";
import { useProductLists } from "./product-lists";
import { PAGE_TITLE_CLASS } from "./utils";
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
  const [productsError, setProductsError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const favoriteIds = lists.favoriteIds;

  useEffect(() => {
    if (!lists.ready) return;
    const ids = [...favoriteIds];
    if (ids.length === 0) return;
    const controller = new AbortController();
    fetch(`/api/products?ids=${ids.join(",")}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: Product[] | { products?: Product[] }) => {
        setProductsError(false);
        setProducts(Array.isArray(data) ? data : (data.products ?? []));
      })
      .catch(() => {
        if (!controller.signal.aborted) setProductsError(true);
      });
    return () => controller.abort();
  }, [favoriteIds, lists.ready, reloadKey]);

  const items = (products ?? []).filter((product) => favoriteIds.has(product.id));
  const failed = productsError || lists.error;
  // Списки из аккаунта ещё грузятся: не показываем «пусто» раньше времени
  const loading = !lists.ready || (favoriteIds.size > 0 && products === null);

  return (
    <div className="shop-container pb-10 pt-3 sm:pt-4">
      <h1 className={`flex items-center gap-2 ${PAGE_TITLE_CLASS}`}>
        <Heart className="size-5 text-[#CC0000]" aria-hidden="true" />
        Избранное
      </h1>
      <p className="mt-1 text-sm text-gray-500">
        {items.length > 0 ? `${items.length} товаров` : "Пока пусто"}
      </p>

      {failed ? (
        <div className="mt-6 flex flex-col items-center gap-3 rounded-xl border border-dashed border-gray-300 py-16 text-center">
          <p className="text-lg font-bold text-gray-900">Не удалось загрузить избранное</p>
          <p className="max-w-xs text-sm text-gray-500">
            Проверьте соединение и попробуйте ещё раз.
          </p>
          <Button
            type="button"
            onClick={() => {
              setReloadKey((key) => key + 1);
              lists.reload();
            }}
            className="mt-1 rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
          >
            Повторить
          </Button>
        </div>
      ) : loading ? (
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
