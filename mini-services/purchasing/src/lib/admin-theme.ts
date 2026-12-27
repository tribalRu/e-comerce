"use client";

// Тема админки закупок (как у админки сайта): светлая/тёмная палитра хранится
// в localStorage; класс .dark вешается на корень страницы и на <html>, чтобы
// порталы Radix (диалоги, поповеры) тоже получали тёмную тему.

import { useEffect, useState } from "react";

const THEME_KEY = "purchasing-admin-theme";

export function useAdminTheme(): { dark: boolean; toggleTheme: () => void } {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    try {
      setDark(window.localStorage.getItem(THEME_KEY) === "dark");
    } catch {
      /* localStorage недоступен — остаёмся на светлой */
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    root.classList.toggle("dark", dark);
    return () => {
      if (!wasDark) root.classList.remove("dark");
    };
  }, [dark]);

  const toggleTheme = () => {
    setDark((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(THEME_KEY, next ? "dark" : "light");
      } catch {
        /* игнорируем */
      }
      return next;
    });
  };

  return { dark, toggleTheme };
}

export function formatUSD(value: number): string {
  return `$${new Intl.NumberFormat("ru-RU").format(value)}`;
}

export function formatRUB(value: number): string {
  return `${new Intl.NumberFormat("ru-RU").format(value)} ₽`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("ru-RU");
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
