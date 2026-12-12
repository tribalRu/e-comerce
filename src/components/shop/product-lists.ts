"use client";

// Списки покупателя «Избранное» и «Купить позже» без сервера: пока нет ЛК,
// они живут в localStorage. Схема записи заранее повторяет будущую таблицу
// аккаунта, поэтому перенос в ЛК = замена адаптера хранилища + syncToAccount(),
// а не переписывание UI.
//
// Будущая серверная схема (Prisma), когда появится аккаунт:
//
//   model ProductListEntry {
//     id        Int      @id @default(autoincrement())
//     userId    Int                      // владелец (после входа)
//     guestKey  String?                  // анонимная корзина/cookie до входа
//     kind      String                   // "favorite" | "later"
//     productId Int
//     createdAt DateTime @default(now())
//     product   Product  @relation(fields: [productId], references: [id], onDelete: Cascade)
//     @@unique([userId, kind, productId])
//     @@index([kind])
//   }
//
// API потом: GET/PUT/DELETE /api/lists?kind=..., POST /api/lists/sync
// (объединение локальных записей с серверными по productId при входе).

import { useCallback, useMemo, useSyncExternalStore } from "react";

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
  const entries = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const favoriteIds = useMemo(() => idsOf(entries, "favorite"), [entries]);
  const laterIds = useMemo(() => idsOf(entries, "later"), [entries]);

  const toggleEntry = useCallback(
    (kind: ProductListKind, productId: number) => toggle(kind, productId),
    [],
  );
  const removeEntry = useCallback(
    (kind: ProductListKind, productId: number) => remove(kind, productId),
    [],
  );
  const moveEntry = useCallback(
    (from: ProductListKind, to: ProductListKind, productId: number) =>
      move(from, to, productId),
    [],
  );

  return { entries, favoriteIds, laterIds, toggle: toggleEntry, remove: removeEntry, move: moveEntry };
}

/**
 * Перенос локальных списков в аккаунт покупателя, когда появится ЛК.
 * Сейчас - заглушка: после авторизации отправит entries на POST /api/lists/sync
 * и очистит localStorage (сервер объединит по productId).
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
