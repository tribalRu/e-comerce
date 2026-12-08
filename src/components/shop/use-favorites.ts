"use client";

// Избранное без сервера: пока нет ЛК/авторизации, список живёт в localStorage.
// Когда появится личный кабинет, это место заменится на API (данные пользователя).
//
// Хранилище внешнее по отношению к React, поэтому подписка - useSyncExternalStore:
// все карточки на странице видят одно состояние и обновляются при переключении.

import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "km_favorites";
const EMPTY: number[] = [];

const listeners = new Set<() => void>();
let cache: number[] | null = null;

function read(): number[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((id): id is number => typeof id === "number") : [];
  } catch {
    return [];
  }
}

function getSnapshot(): number[] {
  cache ??= read();
  return cache;
}

/** На сервере localStorage нет: стабильный пустой список до гидратации */
function getServerSnapshot(): number[] {
  return EMPTY;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function write(next: number[]): void {
  cache = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Приватный режим/квота: избранное останется на сессию
  }
  for (const listener of listeners) listener();
}

export function useFavorites() {
  const ids = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const toggle = useCallback((id: number) => {
    const current = getSnapshot();
    write(current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }, []);

  const isFavorite = useCallback((id: number) => ids.includes(id), [ids]);

  return { ids: new Set(ids), isFavorite, toggle };
}
