"use client";

// Избранное карточки товара: тонкая обёртка над общим хранилищем списков
// (product-lists). Когда появится ЛК, хранилище переедет на API аккаунта,
// а карточка останется без изменений.

import { useProductLists } from "./product-lists";

export function useFavorites() {
  const lists = useProductLists();

  return {
    ids: lists.favoriteIds,
    isFavorite: (id: number) => lists.favoriteIds.has(id),
    toggle: (id: number) => lists.toggle("favorite", id),
  };
}
