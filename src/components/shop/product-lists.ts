"use client";

// Списки покупателя «Избранное» и «Купить позже»: у гостя - localStorage,
// у вошедшего - аккаунт (/api/lists). Форма записи одна для обоих хранилищ,
// поэтому UI не знает, где лежит список.
//
// После входа гостевые записи один раз переносятся в аккаунт
// (POST /api/lists/sync), и только потом читаются серверные: иначе
// покупатель увидит пустое избранное, пока перенос идёт фоном.

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { authClient } from "@/lib/auth-client";

export type ProductListKind = "favorite" | "later";

/** Одна запись списка: та же форма, что будет у строки в БД (без userId). */
export interface ProductListEntry {
  kind: ProductListKind;
  productId: number;
  /** ISO-дата добавления: порядок «сначала новые» и будущее слияние при входе */
  addedAt: string;
}

const STORAGE_KEY = "km_product_lists";
const EMPTY: ProductListEntry[] = [];

const listeners = new Set<() => void>();
let cache: ProductListEntry[] | null = null;

const KINDS: readonly ProductListKind[] = ["favorite", "later"];

function isValid(entry: unknown): entry is ProductListEntry {
  if (typeof entry !== "object" || entry === null) return false;
  const record = entry as Record<string, unknown>;
  return (
    typeof record.kind === "string" &&
    (KINDS as readonly string[]).includes(record.kind) &&
    typeof record.productId === "number" &&
    Number.isInteger(record.productId) &&
    record.productId > 0 &&
    typeof record.addedAt === "string" &&
    !Number.isNaN(Date.parse(record.addedAt))
  );
}

function read(): ProductListEntry[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    // Один товар в одном списке - одна запись (как будущий @@unique).
    const seen = new Set<string>();
    return raw.filter(isValid).filter((entry) => {
      const key = `${entry.kind}:${entry.productId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  } catch {
    return [];
  }
}

function getSnapshot(): ProductListEntry[] {
  cache ??= read();
  return cache;
}

/** На сервере localStorage нет: пустой список до гидратации */
function getServerSnapshot(): ProductListEntry[] {
  return EMPTY;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function write(next: ProductListEntry[]): void {
  cache = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Приватный режим/квота: списки останутся на сессию
  }
  for (const listener of listeners) listener();
}

function mutate(update: (current: ProductListEntry[]) => ProductListEntry[]): void {
  write(update(getSnapshot()));
}

/** Добавить/убрать товар из списка (возвращает новое состояние «в списке»). */
function toggle(kind: ProductListKind, productId: number): boolean {
  const exists = getSnapshot().some(
    (entry) => entry.kind === kind && entry.productId === productId,
  );
  mutate((current) =>
    exists
      ? current.filter((entry) => !(entry.kind === kind && entry.productId === productId))
      : [...current, { kind, productId, addedAt: new Date().toISOString() }],
  );
  return !exists;
}

function remove(kind: ProductListKind, productId: number): void {
  mutate((current) =>
    current.filter((entry) => !(entry.kind === kind && entry.productId === productId)),
  );
}

/** Перенос «Избранное → Купить позже» (или наоборот) без потери даты. */
function move(from: ProductListKind, to: ProductListKind, productId: number): void {
  mutate((current) => {
    const entry = current.find((item) => item.kind === from && item.productId === productId);
    if (!entry) return current;
    const rest = current.filter(
      (item) => !(item.kind === from && item.productId === productId) && !(item.kind === to && item.productId === productId),
    );
    return [...rest, { ...entry, kind: to }];
  });
}

/** Идентификаторы одного списка (новые сначала) - для фильтрации карточек. */
function idsOf(entries: ProductListEntry[], kind: ProductListKind): Set<number> {
  return new Set(
    entries
      .filter((entry) => entry.kind === kind)
      .sort((left, right) => right.addedAt.localeCompare(left.addedAt))
      .map((entry) => entry.productId),
  );
}

export function useProductLists() {
  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? null;

  // Гость: локальное хранилище браузера
  const localEntries = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  // Вошедший: списки из аккаунта (кеш привязан к userId, чтобы не мигать чужими)
  const [remote, setRemote] = useState<{ userId: string; items: ProductListEntry[] } | null>(
    null,
  );
  const [error, setError] = useState(false);
  // Повторная загрузка по кнопке «Повторить»
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    let cancelled = false;
    setError(false);
    (async () => {
      // Сначала переносим гостевые списки, потом читаем серверные
      await syncOnce();
      const data = await loadRemoteLists(userId, controller.signal);
      if (!cancelled) setRemote(data);
    })().catch(() => {
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [userId, reloadKey]);

  const entries = userId
    ? remote?.userId === userId
      ? remote.items
      : []
    : localEntries;
  // Серверные списки ещё не пришли (не путать с «пусто»)
  const ready = !userId || remote?.userId === userId;
  const reload = useCallback(() => setReloadKey((key) => key + 1), []);
  // Перечитать списки с сервера (после неудачной записи)
  const reloadRemote = useCallback(async () => {
    if (!userId) return;
    try {
      setRemote(await loadRemoteLists(userId));
      setError(false);
    } catch {
      setError(true);
    }
  }, [userId]);

  const toggleEntry = useCallback(
    async (kind: ProductListKind, productId: number) => {
      if (!userId) {
        toggle(kind, productId);
        return;
      }
      const current = remote?.userId === userId ? remote.items : [];
      const exists = current.some(
        (entry) => entry.kind === kind && entry.productId === productId,
      );
      const optimistic = exists
        ? current.filter((entry) => !(entry.kind === kind && entry.productId === productId))
        : [...current, { kind, productId, addedAt: new Date().toISOString() }];
      setRemote({ userId, items: optimistic });
      try {
        const response = await fetch("/api/lists", {
          method: exists ? "DELETE" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind, productId }),
        });
        if (!response.ok) throw new Error("lists");
      } catch {
        // Откат по серверу: локальный снимок мог устареть от быстрых кликов
        await reloadRemote();
      }
    },
    [remote, userId, reloadRemote],
  );

  const removeEntry = useCallback(
    async (kind: ProductListKind, productId: number) => {
      if (!userId) {
        remove(kind, productId);
        return;
      }
      const current = remote?.userId === userId ? remote.items : [];
      setRemote({
        userId,
        items: current.filter(
          (entry) => !(entry.kind === kind && entry.productId === productId),
        ),
      });
      try {
        const response = await fetch("/api/lists", {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind, productId }),
        });
        if (!response.ok) throw new Error("lists");
      } catch {
        await reloadRemote();
      }
    },
    [remote, userId, reloadRemote],
  );

  // Перенос между списками: одна оптимистичная правка вместо двух toggle
  const moveEntry = useCallback(
    async (from: ProductListKind, to: ProductListKind, productId: number) => {
      if (!userId) {
        move(from, to, productId);
        return;
      }
      const current = remote?.userId === userId ? remote.items : [];
      const entry = current.find(
        (item) => item.kind === from && item.productId === productId,
      );
      if (!entry) return;
      setRemote({
        userId,
        items: [
          ...current.filter(
            (item) =>
              item.productId !== productId || (item.kind !== from && item.kind !== to),
          ),
          { ...entry, kind: to },
        ],
      });
      try {
        const headers = { "content-type": "application/json" };
        const [removed, added] = await Promise.all([
          fetch("/api/lists", {
            method: "DELETE",
            headers,
            body: JSON.stringify({ kind: from, productId }),
          }),
          fetch("/api/lists", {
            method: "POST",
            headers,
            body: JSON.stringify({ kind: to, productId }),
          }),
        ]);
        if (!removed.ok || !added.ok) throw new Error("lists");
      } catch {
        await reloadRemote();
      }
    },
    [remote, userId, reloadRemote],
  );

  const favoriteIds = useMemo(() => idsOf(entries, "favorite"), [entries]);
  const laterIds = useMemo(() => idsOf(entries, "later"), [entries]);

  return {
    entries,
    favoriteIds,
    laterIds,
    ready,
    error,
    reload,
    toggle: toggleEntry,
    remove: removeEntry,
    move: moveEntry,
  };
}

/** Списки пользователя с сервера (addedAt = createdAt записи). */
async function loadRemoteLists(
  userId: string,
  signal?: AbortSignal,
): Promise<{ userId: string; items: ProductListEntry[] }> {
  const response = await fetch("/api/lists", { signal, cache: "no-store" });
  if (!response.ok) throw new Error("lists");

  const data = (await response.json()) as {
    items: { kind: ProductListKind; productId: number; createdAt: string }[];
  };
  return {
    userId,
    items: data.items.map((entry) => ({
      kind: entry.kind,
      productId: entry.productId,
      addedAt: entry.createdAt,
    })),
  };
}

/**
 * Перенос локальных списков в аккаунт при входе: сервер объединяет их
 * с уже сохранёнными по productId, после чего локальная копия очищается.
 */
export async function syncListsToAccount(): Promise<void> {
  const entries = getSnapshot();
  if (entries.length === 0) return;
  try {
    const response = await fetch("/api/lists/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entries }),
    });
    // Сервер объединил по productId - локальную копию убираем.
    if (response.ok) write([]);
  } catch {
    // Сеть недоступна: списки останутся локальными и перенесутся позже.
  }
}

// Один перенос на все хуки страницы: параллельные POST /lists/sync не нужны
let syncPromise: Promise<void> | null = null;
function syncOnce(): Promise<void> {
  syncPromise ??= syncListsToAccount().finally(() => {
    syncPromise = null;
  });
  return syncPromise;
}
