"use client";

// Недавно просмотренные товары: пока без сервера, id в localStorage
// (не больше 8, последний просмотр - первым). При появлении ЛК этот слой
// можно перенести в аккаунт так же, как списки избранного.

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "km_recently_viewed";
const MAX_ITEMS = 8;
const EMPTY: number[] = [];

const listeners = new Set<() => void>();
let cache: number[] | null = null;

function read(): number[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(raw)
      ? raw.filter((id): id is number => typeof id === "number").slice(0, MAX_ITEMS)
      : [];
  } catch {
    return EMPTY;
  }
}

function getSnapshot(): number[] {
  cache ??= read();
  return cache;
}

function getServerSnapshot(): number[] {
  return EMPTY;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Запомнить просмотр товара (вызывается со страницы товара). */
export function rememberViewed(productId: number): void {
  const next = [productId, ...getSnapshot().filter((id) => id !== productId)].slice(0, MAX_ITEMS);
  cache = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Приватный режим: останется на сессию
  }
  for (const listener of listeners) listener();
}

/** id недавно просмотренных товаров, новые сначала. */
export function useRecentlyViewed(): number[] {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
