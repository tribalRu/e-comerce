"use client";

// Общая тема админки orders (список заказов и аналитика): палитры светлой и
// тёмной темы, хранение выбора в localStorage и форматирование цен.

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";

export interface Palette {
  page: string;
  text: string;
  muted: string;
  card: string;
  border: string;
  inputBg: string;
  inputBorder: string;
  inputText: string;
  secondaryBg: string;
  secondaryText: string;
  accent: string;
  rowBorder: string;
}

export const LIGHT: Palette = {
  page: "#f7f7f7",
  text: "#1f1f1f",
  muted: "#555555",
  card: "#ffffff",
  border: "#e5e5e5",
  inputBg: "#ffffff",
  inputBorder: "#d4d4d4",
  inputText: "#1f1f1f",
  secondaryBg: "#ffffff",
  secondaryText: "#333333",
  accent: "#CC0000",
  rowBorder: "#eeeeee",
};

export const DARK: Palette = {
  page: "#121212",
  text: "#f0f0f0",
  muted: "#b3b3b3",
  card: "#1B1B1D",
  border: "#2C2C30",
  inputBg: "#242424",
  inputBorder: "#444444",
  inputText: "#f0f0f0",
  secondaryBg: "#1B1B1D",
  secondaryText: "#dddddd",
  accent: "#ff6b6b",
  rowBorder: "#2C2C30",
};

const THEME_KEY = "orders-admin-theme";

/** Тема админки (localStorage) и палитра текущего режима. */
export function useAdminTheme(): {
  dark: boolean;
  p: Palette;
  toggleTheme: () => void;
} {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    try {
      setDark(window.localStorage.getItem(THEME_KEY) === "dark");
    } catch {
      /* localStorage недоступен - остаёмся на светлой */
    }
  }, []);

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

  return { dark, p: dark ? DARK : LIGHT, toggleTheme };
}

export function formatRub(value: number): string {
  return `${new Intl.NumberFormat("ru-RU").format(value)} ₽`;
}

export interface AdminStyles {
  page: CSSProperties;
  card: CSSProperties;
  input: CSSProperties;
  filterInput: CSSProperties;
  filterButton: CSSProperties;
  button: CSSProperties;
  secondary: CSSProperties;
  themeButton: CSSProperties;
}

/** Общие стили элементов админки для текущей палитры. */
export function adminStyles(p: Palette): AdminStyles {
  const button: CSSProperties = {
    height: 38,
    padding: "0 16px",
    border: "none",
    borderRadius: 8,
    background: "#CC0000",
    color: "#fff",
    fontWeight: 600,
    fontSize: 14,
    cursor: "pointer",
  };
  const secondary: CSSProperties = {
    ...button,
    background: p.secondaryBg,
    color: p.secondaryText,
    border: `1px solid ${p.inputBorder}`,
  };
  return {
    // Общий каркас страницы: одинаковые поля, отступы и фон во всей админке
    page: {
      padding: 24,
      display: "grid",
      gap: 16,
      alignContent: "start",
      minHeight: "100vh",
      boxSizing: "border-box",
      background: p.page,
      color: p.text,
    },
    card: {
      background: p.card,
      border: `1px solid ${p.border}`,
      borderRadius: 12,
      padding: 16,
      color: p.text,
    },
    input: {
      height: 38,
      padding: "0 12px",
      border: `1px solid ${p.inputBorder}`,
      borderRadius: 8,
      fontSize: 15,
      background: p.inputBg,
      color: p.inputText,
    },
    // Фильтры — в едином pill-стиле с остальными сервисами админки
    filterInput: {
      height: 40,
      padding: "0 14px",
      border: `1px solid ${p.inputBorder}`,
      borderRadius: 999,
      fontSize: 14,
      background: p.inputBg,
      color: p.inputText,
      boxSizing: "border-box",
    },
    filterButton: {
      ...secondary,
      height: 40,
      padding: "0 16px",
      borderRadius: 999,
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
    },
    button,
    secondary,
    themeButton: { ...secondary, width: 38, padding: 0, fontSize: 16 },
  };
}
